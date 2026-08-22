# Backend Notes

The original backend files were a blueprint for a streaming avatar stack. This project now exposes a practical Wav2Lip-backed API instead:

- `GET /api/lipsync/health`
- `POST /api/lipsync/generate`

`POST /api/lipsync/generate` expects:

- `avatar`: image file
- `audio`: audio file

It runs the real `external/Wav2Lip/inference.py` script and returns the generated MP4 file.

All API jobs are persisted in PostgreSQL through `DATABASE_URL`. The backend stores job status, text, uploaded media, and generated media in the `avatar_jobs` table and serves completed audio/video from the database.

## Important limitation

The open-source Wav2Lip project is designed for offline generation, not frame-by-frame real-time websocket streaming. This backend therefore uses Wav2Lip for generation jobs rather than pretending it is a live sync engine.
