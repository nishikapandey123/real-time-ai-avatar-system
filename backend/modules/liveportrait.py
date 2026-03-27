import asyncio
import os
import shutil
import subprocess
import sys
from dataclasses import dataclass
from pathlib import Path


@dataclass
class LivePortraitConfig:
    repo_dir: Path
    python_executable: str
    source_flag: str = "-s"
    driving_flag: str = "-d"
    output_dir_name: str = "animations"

    @classmethod
    def from_env(cls) -> "LivePortraitConfig":
        backend_dir = Path(__file__).resolve().parents[1]
        project_dir = backend_dir.parent
        repo_dir = Path(os.getenv("LIVEPORTRAIT_REPO_DIR", project_dir / "external" / "LivePortrait"))
        python_executable = os.getenv("LIVEPORTRAIT_PYTHON", sys.executable)
        return cls(
            repo_dir=repo_dir,
            python_executable=python_executable,
            source_flag=os.getenv("LIVEPORTRAIT_SOURCE_FLAG", "-s"),
            driving_flag=os.getenv("LIVEPORTRAIT_DRIVING_FLAG", "-d"),
            output_dir_name=os.getenv("LIVEPORTRAIT_OUTPUT_DIR", "animations"),
        )


class LivePortraitRunner:
    def __init__(self, config: LivePortraitConfig | None = None):
        self.config = config or LivePortraitConfig.from_env()

    def validate(self) -> list[str]:
        issues: list[str] = []
        if not self.config.repo_dir.exists():
            issues.append(f"LivePortrait repo not found at {self.config.repo_dir}")
        if not (self.config.repo_dir / "inference.py").exists():
            issues.append(f"inference.py not found in {self.config.repo_dir}")
        weights_dir = self.config.repo_dir / "pretrained_weights"
        if not weights_dir.exists():
            issues.append(f"LivePortrait pretrained_weights not found at {weights_dir}")
        if shutil.which("ffmpeg") is None:
            issues.append("ffmpeg is not installed or not available on PATH")
        return issues

    async def generate(self, source_path: Path, driving_path: Path, output_path: Path) -> subprocess.CompletedProcess[str]:
        output_path.parent.mkdir(parents=True, exist_ok=True)
        animations_dir = self.config.repo_dir / self.config.output_dir_name
        animations_dir.mkdir(parents=True, exist_ok=True)

        command = [
            self.config.python_executable,
            "inference.py",
            self.config.source_flag,
            str(source_path),
            self.config.driving_flag,
            str(driving_path),
        ]

        result = await asyncio.to_thread(
            subprocess.run,
            command,
            cwd=str(self.config.repo_dir),
            capture_output=True,
            text=True,
            check=False,
        )

        if result.returncode != 0:
            return result

        candidates = sorted(
            animations_dir.glob("*.mp4"),
            key=lambda item: item.stat().st_mtime,
            reverse=True,
        )
        if candidates:
            shutil.copy2(candidates[0], output_path)
        return result
