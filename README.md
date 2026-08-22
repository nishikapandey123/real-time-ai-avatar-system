# Real-time AI Avatar System

This project now supports a fully open-source local avatar response flow:

- `VOICE AVATAR`: mic input -> faster-whisper transcription -> Ollama reply -> Piper speech -> Wav2Lip video on the uploaded avatar face
- `WAV2LIP ONLY`: uploaded avatar image + uploaded audio -> Wav2Lip video
- `LIVEPORTRAIT`: uploaded avatar image + driving video -> LivePortrait animation

## 1. Frontend setup

Prerequisites:
- Node.js 18+

```powershell
cd c:\Users\nishika.pandey\Downloads\real-time-ai-avatar-system
npm install
npm run dev
```

Frontend URL:
- `http://localhost:3000`

## 2. Backend setup

Prerequisites:
- Python 3.10+
- Docker with Docker Compose
- Ollama installed locally
- Piper installed locally or available as an executable
- Wav2Lip dependencies and model weights for video generation
- LivePortrait repo and pretrained weights for portrait animation
- `ffmpeg` available on `PATH`

Create and activate the environment:

```powershell
cd c:\Users\nishika.pandey\Downloads\real-time-ai-avatar-system
python -m venv .venv
.venv\Scripts\activate
pip install -r backend\requirements.txt
pip install -r external\Wav2Lip\requirements.txt
```

Start PostgreSQL:

```powershell
docker compose up -d postgres
```

The local database is created with:

- Database: `avatar_db`
- Username: `postgres`
- Password: `root`
- Connection: `postgresql://postgres:root@127.0.0.1:5432/avatar_db`

Override the connection when needed:

```powershell
$env:DATABASE_URL="postgresql://postgres:root@127.0.0.1:5432/avatar_db"
```

Start backend:

```powershell
python backend\server.py
```

Backend URL:
- `http://localhost:8000`

## 3. Ollama setup

Install Ollama for Windows, then pull and run a model:

```powershell
ollama pull llama3.1:8b
ollama run llama3.1:8b
```

Optional env vars:

```powershell
$env:OLLAMA_BASE_URL="http://127.0.0.1:11434"
$env:OLLAMA_MODEL="llama3.1:8b"
```

## 4. Whisper STT setup

Speech-to-text is handled locally with `faster-whisper`.

Optional env vars:

```powershell
$env:WHISPER_MODEL_SIZE="base"
$env:WHISPER_COMPUTE_TYPE="int8"
$env:WHISPER_DEVICE="cpu"
```

For faster systems with a supported GPU, you can switch to a larger model or GPU device.

## 5. Piper TTS setup

You need a local Piper executable and a Piper voice model.

Example env vars:

```powershell
$env:PIPER_BIN="C:\tools\piper\piper.exe"
$env:PIPER_MODEL_PATH="C:\tools\piper\models\en_US-lessac-medium.onnx"
```

Optional Piper tuning:

```powershell
$env:PIPER_SPEAKER="0"
$env:PIPER_LENGTH_SCALE="1.0"
```

Make sure the matching config file also exists:
- `C:\tools\piper\models\en_US-lessac-medium.onnx.json`

## 6. Wav2Lip setup

Also required:
- Wav2Lip checkpoint in `external\Wav2Lip\checkpoints\wav2lip_gan.pth`
- face detector weight in `external\Wav2Lip\face_detection\detection\sfd\s3fd.pth`

Optional env vars:

```powershell
$env:WAV2LIP_REPO_DIR="c:\Users\nishika.pandey\Downloads\real-time-ai-avatar-system\external\Wav2Lip"
$env:WAV2LIP_CHECKPOINT_PATH="c:\Users\nishika.pandey\Downloads\real-time-ai-avatar-system\external\Wav2Lip\checkpoints\wav2lip_gan.pth"
$env:WAV2LIP_PYTHON="c:\Users\nishika.pandey\Downloads\real-time-ai-avatar-system\.venv\Scripts\python.exe"
```

## 7. LivePortrait setup

Also required:
- LivePortrait repo in `external\LivePortrait`
- pretrained weights inside `external\LivePortrait\pretrained_weights`

Optional env vars:

```powershell
$env:LIVEPORTRAIT_REPO_DIR="c:\Users\nishika.pandey\Downloads\real-time-ai-avatar-system\external\LivePortrait"
$env:LIVEPORTRAIT_PYTHON="c:\Users\nishika.pandey\Downloads\real-time-ai-avatar-system\.venv\Scripts\python.exe"
```

## 7. Health checks

Open these URLs after starting the backend:

- `http://localhost:8000/api/open-source/health`
- `http://localhost:8000/api/lipsync/health`
- `http://localhost:8000/api/liveportrait/health`

The open-source health endpoint reports readiness for:
- PostgreSQL
- Ollama
- faster-whisper
- Piper
- Wav2Lip
- LivePortrait

## 8. How to use

### Voice avatar
1. Start Ollama.
2. Start backend with Piper and Wav2Lip env vars set.
3. Start frontend.
4. Upload an avatar image.
5. Click `Connect Avatar Pipeline`.
6. Click `Speak to Avatar` and allow microphone access.
7. Speak your prompt, then click `Stop Recording`.
8. The backend will return:
   - transcribed speech
   - generated reply text
   - generated speech audio
   - final Wav2Lip video using the same uploaded face

### Wav2Lip only
1. Upload an avatar image.
2. Switch to `WAV2LIP ONLY`.
3. Upload an audio file.
4. Click `Generate Wav2Lip Video`.

### LivePortrait
1. Upload an avatar image.
2. Switch to `LIVEPORTRAIT`.
3. Upload a driving video.
4. Click `Generate LivePortrait Video`.

## API endpoints

- `GET /api/open-source/health`
- `GET /api/database/health`
- `GET /api/open-source/history`
- `POST /api/open-source/chat`
- `POST /api/open-source/avatar-response`
- `POST /api/open-source/avatar-voice-response`
- `GET /api/jobs/{job_id}/audio`
- `GET /api/jobs/{job_id}/video`
- `GET /api/jobs/{job_id}`
- `GET /api/lipsync/health`
- `POST /api/lipsync/generate`
- `GET /api/liveportrait/health`
- `POST /api/liveportrait/generate`

## PostgreSQL persistence

The backend creates the `avatar_jobs` table automatically. Each operation records its status and metadata. Chat text, transcripts, replies, uploaded avatar/audio/driving media, generated speech, generated videos, failures, and websocket audio are stored in PostgreSQL. Generated media URLs read the saved bytes from PostgreSQL, so completed results do not depend on files under `backend/jobs`.
