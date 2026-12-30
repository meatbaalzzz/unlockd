"""Fail when a relative Markdown link points at a file that does not exist."""
import re
import subprocess
import sys
from pathlib import Path

# The site's guides link to each other's pages: "../games/" is the page of games.md.
GUIDES = "apps/landing/src/docs/"
PAGE = re.compile(r"\.\./([\w-]+)/")


def exists(name, target):
    page = PAGE.fullmatch(target) if name.startswith(GUIDES) else None
    return (Path(name).parent / (f"{page[1]}.md" if page else target)).exists()


files = subprocess.check_output(["git", "ls-files", "*.md"], text=True).split()
bad = []
for name in files:
    if "/vendor/" in name:
        continue
    for target in re.findall(r"\]\(([^)#\s]+)", Path(name).read_text(encoding="utf-8")):
        if re.match(r"[a-z]+:", target):
            continue
        if not exists(name, target):
            bad.append(f"{name}: {target}")
print("\n".join(bad) or f"{len(files)} files checked")
sys.exit(bool(bad))
