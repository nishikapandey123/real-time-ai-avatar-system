import asyncio
import os
import shutil
import subprocess
import sys
from dataclasses import dataclass
from pathlib import Path

from PIL import Image


@dataclass
class Wav2LipConfig:
    repo_dir: Path
    checkpoint_path: Path
    python_executable: str
    face_det_batch_size: int = 16
    wav2lip_batch_size: int = 96
    resize_factor: int = 2
    pads: tuple[int, int, int, int] = (0, 20, 0, 0)
    nosmooth: bool = True

    @classmethod
    def from_env(cls) -> "Wav2LipConfig":
        backend_dir = Path(__file__).resolve().parents[1]
        project_dir = backend_dir.parent
        repo_dir = Path(os.getenv("WAV2LIP_REPO_DIR", project_dir / "external" / "Wav2Lip"))
        checkpoint_path = Path(
            os.getenv(
                "WAV2LIP_CHECKPOINT_PATH",
                repo_dir / "checkpoints" / "wav2lip_gan.pth",
            )
        )
        python_executable = os.getenv("WAV2LIP_PYTHON", sys.executable)
        pads = tuple(int(value) for value in os.getenv("WAV2LIP_PADS", "0 20 0 0").split())
        return cls(
            repo_dir=repo_dir,
            checkpoint_path=checkpoint_path,
            python_executable=python_executable,
            face_det_batch_size=int(os.getenv("WAV2LIP_FACE_DET_BATCH_SIZE", "16")),
            wav2lip_batch_size=int(os.getenv("WAV2LIP_BATCH_SIZE", "96")),
            resize_factor=int(os.getenv("WAV2LIP_RESIZE_FACTOR", "2")),
            pads=(pads[0], pads[1], pads[2], pads[3]),
            nosmooth=os.getenv("WAV2LIP_NOSMOOTH", "true").lower() == "true",
        )


class Wav2LipRunner:
    def __init__(self, config: Wav2LipConfig | None = None):
        self.config = config or Wav2LipConfig.from_env()

    def validate(self) -> list[str]:
        issues: list[str] = []
        if not self.config.repo_dir.exists():
            issues.append(f"Wav2Lip repo not found at {self.config.repo_dir}")
        if not (self.config.repo_dir / "inference.py").exists():
            issues.append(f"inference.py not found in {self.config.repo_dir}")
        if not self.config.checkpoint_path.exists():
            issues.append(f"Wav2Lip checkpoint not found at {self.config.checkpoint_path}")
        if shutil.which("ffmpeg") is None:
            issues.append("ffmpeg is not installed or not available on PATH")
        return issues

    def normalize_face_image(self, face_path: Path) -> Path:
        suffix = face_path.suffix.lower()
        if suffix not in {".png", ".jpg", ".jpeg", ".webp"}:
            return face_path

        normalized_path = face_path.with_name(f"{face_path.stem}-rgb.jpg")
        with Image.open(face_path) as image:
            rgb_image = image.convert("RGB")
            rgb_image.save(normalized_path, format="JPEG")
        return normalized_path

    async def generate(self, face_path: Path, audio_path: Path, output_path: Path) -> subprocess.CompletedProcess[str]:
        output_path.parent.mkdir(parents=True, exist_ok=True)
        (self.config.repo_dir / "temp").mkdir(parents=True, exist_ok=True)
        (self.config.repo_dir / "results").mkdir(parents=True, exist_ok=True)

        normalized_face_path = self.normalize_face_image(face_path)

        command = [
            self.config.python_executable,
            "inference.py",
            "--checkpoint_path",
            str(self.config.checkpoint_path),
            "--face",
            str(normalized_face_path),
            "--audio",
            str(audio_path),
            "--outfile",
            str(output_path),
            "--face_det_batch_size",
            str(self.config.face_det_batch_size),
            "--wav2lip_batch_size",
            str(self.config.wav2lip_batch_size),
            "--resize_factor",
            str(self.config.resize_factor),
            "--pads",
            *(str(value) for value in self.config.pads),
        ]
        if self.config.nosmooth:
            command.append("--nosmooth")

        return await asyncio.to_thread(
            subprocess.run,
            command,
            cwd=str(self.config.repo_dir),
            capture_output=True,
            text=True,
            check=False,
        )
