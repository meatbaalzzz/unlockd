"""Marks a mod as enabled by default. The runtime reads the field; the mod tool cannot write it."""
import json
import os
import sys
import zipfile

path = sys.argv[1]
with zipfile.ZipFile(path) as mod:
    files = {name: mod.read(name) for name in mod.namelist()}
manifest = json.loads(files["mod.json"])
manifest["enabled_by_default"] = True
files["mod.json"] = json.dumps(manifest, indent=2).encode()
with zipfile.ZipFile(path + ".tmp", "w", zipfile.ZIP_DEFLATED) as mod:
    for name, data in sorted(files.items()):
        mod.writestr(zipfile.ZipInfo(name, (1980, 1, 1, 0, 0, 0)), data)
os.replace(path + ".tmp", path)
