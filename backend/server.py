import json
import logging
import os
import shutil
import urllib.error
import urllib.request
import uuid
from pathlib import Path

import uvicorn
from fastapi import FastAPI, File, Form, HTTPException, UploadFile, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from pydantic import BaseModel

from modules.stt import WhisperRunner
from modules.tts import PiperRunner
from modules.wav2lip import Wav2LipRunner
from modules.liveportrait import LivePortraitRunner

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

app = FastAPI()
runner = Wav2LipRunner()
liveportrait_runner = LivePortraitRunner()
tts_runner = PiperRunner()
stt_runner = WhisperRunner()
backend_dir = Path(__file__).resolve().parent
jobs_dir = backend_dir / "jobs"
jobs_dir.mkdir(parents=True, exist_ok=True)
OLLAMA_BASE_URL = os.getenv("OLLAMA_BASE_URL", "http://127.0.0.1:11434")
OLLAMA_MODEL = os.getenv("OLLAMA_MODEL", "llama3.1:8b")
SYSTEM_PROMPT = "You are a helpful AI avatar assistant. Reply in 1 or 2 short spoken sentences only, under 35 words, with no lists."
OLLAMA_NUM_PREDICT = int(os.getenv("OLLAMA_NUM_PREDICT", "48"))
OLLAMA_NUM_CTX = int(os.getenv("OLLAMA_NUM_CTX", "1024"))
OLLAMA_TEMPERATURE = float(os.getenv("OLLAMA_TEMPERATURE", "0.6"))

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class ConnectionManager:
    def __init__(self):
        self.active_connections: list[WebSocket] = []

    async def city_connect(self, websocket: WebSocket):
        await websocket.accept()
        self.active_connections.append(websocket)

    def disconnect(self, websocket: WebSocket):
        if websocket in self.active_connections:
            self.active_connections.remove(websocket)


class ChatRequest(BaseModel):
    message: str


manager = ConnectionManager()


def ollama_request(path: str, payload: dict | None = None) -> dict:
    url = f"{OLLAMA_BASE_URL}{path}"
    data = None
    headers = {}
    if payload is not None:
        data = json.dumps(payload).encode("utf-8")
        headers["Content-Type"] = "application/json"
    request = urllib.request.Request(url, data=data, headers=headers)
    with urllib.request.urlopen(request, timeout=120) as response:
        return json.loads(response.read().decode("utf-8"))


def check_ollama() -> dict:
    try:
        tags = ollama_request("/api/tags")
        models = [model.get("name") for model in tags.get("models", [])]
        return {
            "ready": OLLAMA_MODEL in models,
            "available_models": models,
            "selected_model": OLLAMA_MODEL,
            "base_url": OLLAMA_BASE_URL,
        }
    except urllib.error.URLError as exc:
        return {
            "ready": False,
            "available_models": [],
            "selected_model": OLLAMA_MODEL,
            "base_url": OLLAMA_BASE_URL,
            "error": str(exc),
        }


def generate_reply(user_message: str) -> str:
    response = ollama_request(
        "/api/chat",
        {
            "model": OLLAMA_MODEL,
            "stream": False,
            "messages": [
                {"role": "system", "content": SYSTEM_PROMPT},
                {"role": "user", "content": user_message},
            ],
            "options": {
                "num_predict": OLLAMA_NUM_PREDICT,
                "num_ctx": OLLAMA_NUM_CTX,
                "temperature": OLLAMA_TEMPERATURE,
            },
        },
    )
    return response.get("message", {}).get("content", "").strip()


def save_upload(upload: UploadFile, target_path: Path) -> None:
    target_path.parent.mkdir(parents=True, exist_ok=True)
    with target_path.open("wb") as file_handle:
        shutil.copyfileobj(upload.file, file_handle)


def infer_expression(text: str) -> str:
    lowered = text.lower()
    positive_words = ["great", "happy", "glad", "wonderful", "excellent", "love"]
    thinking_words = ["think", "consider", "maybe", "perhaps", "let's", "hmm"]
    if any(word in lowered for word in positive_words) or "!" in text:
        return "happy"
    if any(word in lowered for word in thinking_words):
        return "thinking"
    return "speaking"


def pipeline_status() -> dict:
    ollama_status = check_ollama()
    stt_issues = stt_runner.validate()
    tts_issues = tts_runner.validate()
    wav2lip_issues = runner.validate()
    liveportrait_issues = liveportrait_runner.validate()
    return {
        "ready": ollama_status.get("ready") and not stt_issues and not tts_issues and not wav2lip_issues,
        "ollama": ollama_status,
        "stt_ready": len(stt_issues) == 0,
        "stt_issues": stt_issues,
        "tts_ready": len(tts_issues) == 0,
        "tts_issues": tts_issues,
        "wav2lip_ready": len(wav2lip_issues) == 0,
        "wav2lip_issues": wav2lip_issues,
        "liveportrait_ready": len(liveportrait_issues) == 0,
        "liveportrait_issues": liveportrait_issues,
    }


@app.get("/api/open-source/health")
async def open_source_health():
    return pipeline_status()


@app.post("/api/open-source/chat")
async def open_source_chat(request: ChatRequest):
    if not request.message.strip():
        raise HTTPException(status_code=400, detail="Message is required.")

    status = pipeline_status()
    if not status["ollama"].get("ready"):
        raise HTTPException(status_code=500, detail={"message": "Ollama is not ready.", **status})

    try:
        reply = generate_reply(request.message)
    except urllib.error.URLError as exc:
        raise HTTPException(status_code=500, detail=f"Failed to reach Ollama: {exc}") from exc

    return {"reply": reply, "model": OLLAMA_MODEL, "expression": infer_expression(reply)}


@app.post("/api/open-source/avatar-response")
async def open_source_avatar_response(message: str = Form(...), avatar: UploadFile = File(...)):
    if not message.strip():
        raise HTTPException(status_code=400, detail="Message is required.")

    status = pipeline_status()
    if not status["ready"] and (not status["ollama"].get("ready") or not status["tts_ready"] or not status["wav2lip_ready"]):
        raise HTTPException(status_code=500, detail={"message": "Avatar pipeline is not ready.", **status})

    job_id = uuid.uuid4().hex
    job_dir = jobs_dir / job_id
    inputs_dir = job_dir / "inputs"
    outputs_dir = job_dir / "outputs"
    inputs_dir.mkdir(parents=True, exist_ok=True)
    outputs_dir.mkdir(parents=True, exist_ok=True)

    avatar_path = inputs_dir / (avatar.filename or "avatar.png")
    audio_path = outputs_dir / "reply.wav"
    video_path = outputs_dir / "avatar-response.mp4"
    text_path = outputs_dir / "reply.txt"

    save_upload(avatar, avatar_path)

    try:
        reply = generate_reply(message)
    except urllib.error.URLError as exc:
        raise HTTPException(status_code=500, detail=f"Failed to reach Ollama: {exc}") from exc

    text_path.write_text(reply, encoding="utf-8")
    tts_result = await tts_runner.synthesize_to_file(reply, audio_path)
    if tts_result.returncode != 0 or not audio_path.exists():
        raise HTTPException(status_code=500, detail={"message": "Speech synthesis failed.", "stdout": tts_result.stdout[-4000:], "stderr": tts_result.stderr[-4000:]})

    wav2lip_result = await runner.generate(avatar_path, audio_path, video_path)
    if wav2lip_result.returncode != 0 or not video_path.exists():
        raise HTTPException(status_code=500, detail={"message": "Wav2Lip generation failed.", "stdout": wav2lip_result.stdout[-4000:], "stderr": wav2lip_result.stderr[-4000:]})

    expression = infer_expression(reply)
    return {
        "reply": reply,
        "model": OLLAMA_MODEL,
        "job_id": job_id,
        "expression": expression,
        "audio_url": f"/api/jobs/{job_id}/audio",
        "video_url": f"/api/jobs/{job_id}/video",
    }


@app.post("/api/open-source/avatar-voice-response")
async def open_source_avatar_voice_response(avatar: UploadFile = File(...), audio: UploadFile = File(...)):
    status = pipeline_status()
    if not status["ready"]:
        raise HTTPException(status_code=500, detail={"message": "Avatar voice pipeline is not ready.", **status})

    job_id = uuid.uuid4().hex
    job_dir = jobs_dir / job_id
    inputs_dir = job_dir / "inputs"
    outputs_dir = job_dir / "outputs"
    inputs_dir.mkdir(parents=True, exist_ok=True)
    outputs_dir.mkdir(parents=True, exist_ok=True)

    avatar_path = inputs_dir / (avatar.filename or "avatar.png")
    prompt_audio_path = inputs_dir / (audio.filename or "prompt.webm")
    reply_audio_path = outputs_dir / "reply.wav"
    video_path = outputs_dir / "avatar-response.mp4"
    transcript_path = outputs_dir / "transcript.txt"
    text_path = outputs_dir / "reply.txt"

    save_upload(avatar, avatar_path)
    save_upload(audio, prompt_audio_path)

    transcript = stt_runner.transcribe(prompt_audio_path)
    if not transcript:
        raise HTTPException(status_code=500, detail="Speech-to-text produced an empty transcript.")

    transcript_path.write_text(transcript, encoding="utf-8")

    try:
        reply = generate_reply(transcript)
    except urllib.error.URLError as exc:
        raise HTTPException(status_code=500, detail=f"Failed to reach Ollama: {exc}") from exc

    text_path.write_text(reply, encoding="utf-8")
    tts_result = await tts_runner.synthesize_to_file(reply, reply_audio_path)
    if tts_result.returncode != 0 or not reply_audio_path.exists():
        raise HTTPException(status_code=500, detail={"message": "Speech synthesis failed.", "stdout": tts_result.stdout[-4000:], "stderr": tts_result.stderr[-4000:]})

    wav2lip_result = await runner.generate(avatar_path, reply_audio_path, video_path)
    if wav2lip_result.returncode != 0 or not video_path.exists():
        raise HTTPException(status_code=500, detail={"message": "Wav2Lip generation failed.", "stdout": wav2lip_result.stdout[-4000:], "stderr": wav2lip_result.stderr[-4000:]})

    expression = infer_expression(reply)
    return {
        "transcript": transcript,
        "reply": reply,
        "model": OLLAMA_MODEL,
        "job_id": job_id,
        "expression": expression,
        "audio_url": f"/api/jobs/{job_id}/audio",
        "video_url": f"/api/jobs/{job_id}/video",
    }


@app.get("/api/jobs/{job_id}/audio")
async def get_job_audio(job_id: str):
    audio_path = jobs_dir / job_id / "outputs" / "reply.wav"
    if not audio_path.exists():
        raise HTTPException(status_code=404, detail="Audio not found.")
    return FileResponse(path=audio_path, media_type="audio/wav", filename=f"{job_id}.wav")


@app.get("/api/jobs/{job_id}/video")
async def get_job_video(job_id: str):
    video_path = jobs_dir / job_id / "outputs" / "avatar-response.mp4"
    if not video_path.exists():
        raise HTTPException(status_code=404, detail="Video not found.")
    return FileResponse(path=video_path, media_type="video/mp4", filename=f"{job_id}.mp4")


@app.get("/api/lipsync/health")
async def lipsync_health():
    issues = runner.validate()
    return {
        "ready": len(issues) == 0,
        "issues": issues,
        "repo_dir": str(runner.config.repo_dir),
        "checkpoint_path": str(runner.config.checkpoint_path),
        "python_executable": runner.config.python_executable,
    }


@app.post("/api/lipsync/generate")
async def generate_lipsync(avatar: UploadFile = File(...), audio: UploadFile = File(...)):
    issues = runner.validate()
    if issues:
        raise HTTPException(status_code=500, detail={"message": "Wav2Lip is not configured correctly.", "issues": issues})

    job_id = uuid.uuid4().hex
    job_dir = jobs_dir / job_id
    inputs_dir = job_dir / "inputs"
    outputs_dir = job_dir / "outputs"
    inputs_dir.mkdir(parents=True, exist_ok=True)
    outputs_dir.mkdir(parents=True, exist_ok=True)

    avatar_path = inputs_dir / (avatar.filename or "avatar.png")
    audio_path = inputs_dir / (audio.filename or "audio.wav")
    output_path = outputs_dir / "wav2lip-result.mp4"

    save_upload(avatar, avatar_path)
    save_upload(audio, audio_path)

    result = await runner.generate(avatar_path, audio_path, output_path)
    if result.returncode != 0 or not output_path.exists():
        raise HTTPException(status_code=500, detail={"message": "Wav2Lip generation failed.", "stdout": result.stdout[-4000:], "stderr": result.stderr[-4000:]})

    return FileResponse(path=output_path, media_type="video/mp4", filename=f"wav2lip-{job_id}.mp4")


@app.get("/api/liveportrait/health")
async def liveportrait_health():
    issues = liveportrait_runner.validate()
    return {
        "ready": len(issues) == 0,
        "issues": issues,
        "repo_dir": str(liveportrait_runner.config.repo_dir),
        "python_executable": liveportrait_runner.config.python_executable,
    }


@app.post("/api/liveportrait/generate")
async def generate_liveportrait(source: UploadFile = File(...), driving: UploadFile = File(...)):
    issues = liveportrait_runner.validate()
    if issues:
        raise HTTPException(status_code=500, detail={"message": "LivePortrait is not configured correctly.", "issues": issues})

    job_id = uuid.uuid4().hex
    job_dir = jobs_dir / job_id
    inputs_dir = job_dir / "inputs"
    outputs_dir = job_dir / "outputs"
    inputs_dir.mkdir(parents=True, exist_ok=True)
    outputs_dir.mkdir(parents=True, exist_ok=True)

    source_path = inputs_dir / (source.filename or "source.png")
    driving_path = inputs_dir / (driving.filename or "driving.mp4")
    output_path = outputs_dir / "liveportrait-result.mp4"

    save_upload(source, source_path)
    save_upload(driving, driving_path)

    result = await liveportrait_runner.generate(source_path, driving_path, output_path)
    if result.returncode != 0 or not output_path.exists():
        raise HTTPException(status_code=500, detail={"message": "LivePortrait generation failed.", "stdout": result.stdout[-4000:], "stderr": result.stderr[-4000:]})

    return FileResponse(path=output_path, media_type="video/mp4", filename=f"liveportrait-{job_id}.mp4")


@app.websocket("/ws/avatar")
async def avatar_endpoint(websocket: WebSocket):
    await manager.city_connect(websocket)
    try:
        while True:
            data = await websocket.receive_bytes()
            await websocket.send_json({"status": "processing", "chunk_received": len(data)})
    except WebSocketDisconnect:
        manager.disconnect(websocket)
        logger.info("Client disconnected")


if __name__ == "__main__":
    uvicorn.run(app, host="0.0.0.0", port=8000)
