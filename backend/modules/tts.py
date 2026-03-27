import asyncio
import os
import shutil
import subprocess
from dataclasses import dataclass
from pathlib import Path


@dataclass
class PiperConfig:
    executable: str
    model_path: Path
    speaker: int | None = None
    length_scale: float | None = None

    @classmethod
    def from_env(cls) -> "PiperConfig":
        executable = os.getenv("PIPER_BIN", shutil.which("piper") or "piper")
        model_path = Path(os.getenv("PIPER_MODEL_PATH", "models/piper/en_US-lessac-medium.onnx"))
        speaker_value = os.getenv("PIPER_SPEAKER")
        length_scale_value = os.getenv("PIPER_LENGTH_SCALE")
        return cls(
            executable=executable,
            model_path=model_path,
            speaker=int(speaker_value) if speaker_value else None,
            length_scale=float(length_scale_value) if length_scale_value else None,
        )


class PiperRunner:
    def __init__(self, config: PiperConfig | None = None):
        self.config = config or PiperConfig.from_env()

    def validate(self) -> list[str]:
        issues: list[str] = []
        executable_path = shutil.which(self.config.executable) if Path(self.config.executable).name == self.config.executable else self.config.executable
        if not executable_path and not Path(self.config.executable).exists():
            issues.append(f"Piper executable not found: {self.config.executable}")
        if not self.config.model_path.exists():
            issues.append(f"Piper model not found at {self.config.model_path}")
        return issues

    async def synthesize_to_file(self, text: str, output_path: Path) -> subprocess.CompletedProcess[str]:
        output_path.parent.mkdir(parents=True, exist_ok=True)
        command = [
            self.config.executable,
            "--model",
            str(self.config.model_path),
            "--output_file",
            str(output_path),
        ]
        if self.config.speaker is not None:
            command.extend(["--speaker", str(self.config.speaker)])
        if self.config.length_scale is not None:
            command.extend(["--length_scale", str(self.config.length_scale)])

        return await asyncio.to_thread(
            subprocess.run,
            command,
            input=text,
            capture_output=True,
            text=True,
            check=False,
        )
