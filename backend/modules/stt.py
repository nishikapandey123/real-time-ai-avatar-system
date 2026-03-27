from pathlib import Path
import os
from dataclasses import dataclass


@dataclass
class WhisperConfig:
    model_size: str
    compute_type: str
    device: str
    beam_size: int
    language: str | None

    @classmethod
    def from_env(cls) -> "WhisperConfig":
        language = os.getenv("WHISPER_LANGUAGE", "en").strip() or None
        return cls(
            model_size=os.getenv("WHISPER_MODEL_SIZE", "tiny"),
            compute_type=os.getenv("WHISPER_COMPUTE_TYPE", "int8"),
            device=os.getenv("WHISPER_DEVICE", "cpu"),
            beam_size=int(os.getenv("WHISPER_BEAM_SIZE", "1")),
            language=language,
        )


class WhisperRunner:
    def __init__(self, config: WhisperConfig | None = None):
        self.config = config or WhisperConfig.from_env()
        self._model = None
        self._import_error = None

    def validate(self) -> list[str]:
        try:
            import faster_whisper  # noqa: F401
        except Exception as exc:
            self._import_error = str(exc)
            return [f"faster-whisper is not available: {exc}"]
        return []

    def _get_model(self):
        if self._model is not None:
            return self._model
        from faster_whisper import WhisperModel

        self._model = WhisperModel(
            self.config.model_size,
            device=self.config.device,
            compute_type=self.config.compute_type,
        )
        return self._model

    def transcribe(self, audio_path: Path) -> str:
        model = self._get_model()
        segments, _info = model.transcribe(
            str(audio_path),
            vad_filter=True,
            beam_size=self.config.beam_size,
            language=self.config.language,
            condition_on_previous_text=False,
            without_timestamps=True,
        )
        text = " ".join(segment.text.strip() for segment in segments if segment.text.strip())
        return text.strip()
