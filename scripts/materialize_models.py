"""Safe, zero-download utility to materialize Hugging Face cache symlinks into regular files.

Run only if bind-mounting Windows-created NTFS symlinks into a Linux container fails to resolve
snapshot files inside ai-service/models/{embeddings,whisper}. Never contacts the internet.
"""
from __future__ import annotations

import os
import shutil
from pathlib import Path


def materialize_symlinks(root: Path) -> tuple[int, int]:
    replaced = 0
    skipped = 0
    for dirpath, _dirnames, filenames in os.walk(root):
        for name in filenames:
            p = Path(dirpath) / name
            if not p.is_symlink():
                continue
            target_raw = os.readlink(p)
            # Normalize Windows backslash relative targets for cross-platform safety
            norm_target = target_raw.replace("\\", "/")
            candidate = (p.parent / norm_target).resolve()
            if not candidate.is_file():
                print(f"[SKIP] Unresolved symlink: {p} -> {target_raw}")
                skipped += 1
                continue
            tmp = p.with_suffix(p.suffix + ".materialize_tmp")
            shutil.copy2(candidate, tmp)
            p.unlink()
            tmp.rename(p)
            print(f"[OK] Materialized: {p.relative_to(root)}")
            replaced += 1
    return replaced, skipped


if __name__ == "__main__":
    models_dir = Path(__file__).resolve().parents[1] / "ai-service" / "models"
    if not models_dir.is_dir():
        raise SystemExit(f"Models directory not found: {models_dir}")
    ok, skip = materialize_symlinks(models_dir)
    print(f"Done. Materialized={ok}, Skipped={skip}")
