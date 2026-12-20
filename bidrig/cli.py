"""Helpers shared by the command-line scripts: repo paths, result folders and seed parsing."""

from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RESULTS = ROOT / "results"


def results_dir(group: str) -> Path:
    """Folder ``results/<group>`` (benchmark, locked, literature, real, retraining), created if needed."""
    path = RESULTS / group
    path.mkdir(parents=True, exist_ok=True)
    return path


def parse_seeds(text: str) -> list[int]:
    """'0-9' -> [0..9]; '0,3,5' -> [0, 3, 5]."""
    if "-" in text:
        a, b = text.split("-")
        return list(range(int(a), int(b) + 1))
    return [int(s) for s in text.split(",")]
