"""Fail when a relative Markdown link points at a file that does not exist."""
import re
import subprocess
import sys
from pathlib import Path

files = subprocess.check_output(["git", "ls-files", "*.md"], text=True).split()
bad = []
for name in files:
    if "/vendor/" in name:
        continue
    for target in re.findall(r"\]\(([^)#\s]+)", Path(name).read_text(encoding="utf-8")):
        if re.match(r"[a-z]+:", target):
            continue
        if not (Path(name).parent / target).exists():
            bad.append(f"{name}: {target}")
print("\n".join(bad) or f"{len(files)} files checked")
sys.exit(bool(bad))
