import asyncio
import logging
from faster_whisper import WhisperModel
import google.generativeai as genai
import os
import subprocess
import numpy as np

logger = logging.getLogger(__name__)

class STTModule:
    """Faster-Whisper for low-latency transcription."""
    def __init__(self, model_size="base"):
        # Use 'cuda' if GPU is available, else 'cpu'
        self.model = WhisperModel(model_size, device="cpu", compute_type="int8")

    async def transcribe(self, audio_bytes):
        # In production, we'd use a temporary file or buffer
        # Whisper expects a path or ndarray
        segments, info = self.model.transcribe(audio_bytes, beam_size=5)
        text = " ".join([segment.text for segment in segments])
        return text

class LLMModule:
    """Google Gemini Pro for conversational intelligence."""
    def __init__(self, api_key):
        genai.configure(api_key=api_key)
        self.model = genai.GenerativeModel('gemini-1.5-flash')

    async def generate_response(self, prompt):
        # Streaming response for low latency
        response = await asyncio.to_thread(self.model.generate_content, prompt, stream=True)
        for chunk in response:
            yield chunk.text

class TTSModule:
    """Piper TTS (ONNX) for sub-100ms voice generation."""
    def __init__(self, model_path="en_US-lessac-medium.onnx"):
        self.model_path = model_path

    async def speak(self, text):
        # Piper is extremely fast and can run as a subprocess or via ONNXRuntime
        # Example using subprocess for simplicity in this blueprint
        process = await asyncio.create_subprocess_exec(
            'piper', '--model', self.model_path, '--output_raw',
            stdin=subprocess.PIPE, stdout=subprocess.PIPE
        )
        stdout, _ = await process.communicate(input=text.encode())
        return stdout # Raw PCM audio
