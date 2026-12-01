r"""Builds the release files in installer\ from dist\Orlune:
  Moku-Update-vX.zip            the whole app (what Setup and first-time updates use)
  Moku-Update-vX.zip.sha256
  Moku-Delta-vOLD-to-vX.zip     only the files that changed since the previous release (small), plus a delete list
  Moku-Delta-vOLD-to-vX.zip.sha256
release-history\files-vX.json remembers every file's hash for each release, so the next build can diff against it.
Run by build.ps1 (python make_release.py)."""
import hashlib
import json
import os
import re
import sys
import zipfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from version import NOTES, VERSION  # noqa: E402

ROOT, OUT, HIST = "dist\\Orlune", "installer", "release-history"
SKIP = (".gguf", ".part")


def vt(v):
    return tuple(int(x) for x in v.split("."))


def sha_file(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(4 * 1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def write_sha(path):
    with open(path + ".sha256", "w") as f:
        f.write(sha_file(path) + "  " + os.path.basename(path) + "\n")


files = {}
for d, _, fs in os.walk(ROOT):
    for f in fs:
        if f.endswith(SKIP):
            continue
        p = os.path.join(d, f)
        files[os.path.relpath(p, ROOT).replace(os.sep, "/")] = (p, os.path.getsize(p), sha_file(p))
# The program is Orlune.exe. Installs from before the rename have an updater that restarts Moku.exe after an update,
# so the zips also carry the same program under that old name; the app hides or deletes that copy itself.
if "Orlune.exe" in files:
    files["Quasar.exe"] = files["Orlune.exe"]   # 2.x updaters restart Quasar.exe
    files["Moku.exe"] = files["Orlune.exe"]     # 1.x updaters restart Moku.exe
size = sum(v[1] for v in files.values())
os.makedirs(OUT, exist_ok=True)
os.makedirs(HIST, exist_ok=True)

ONLY_DELTAS = '--deltas-only' in sys.argv  # add missing deltas to an already published release, keep its full zip

if not ONLY_DELTAS:
    # the full update zip
    full = os.path.join(OUT, "Moku-Update-v" + VERSION + ".zip")
    with zipfile.ZipFile(full, "w", zipfile.ZIP_DEFLATED, compresslevel=6) as z:
        z.writestr("moku-update.json", json.dumps({"app": "Moku", "version": VERSION, "notes": NOTES, "size": size}, indent=2))
        for rel, (p, _, _) in files.items():
            z.write(p, "app/" + rel)
    write_sha(full)
    print("wrote", full)


# a delta from EVERY earlier release we have a history file for (each is small), so Moku can update from any of them
prevs = []
for n in os.listdir(HIST):
    m = re.match(r"^files-(\d+(?:\.\d+)*)\.json$", n)
    if m and vt(m.group(1)) < vt(VERSION):
        prevs.append(m.group(1))
prevs = sorted(prevs, key=vt, reverse=True)[:6]
for prev in prevs:
    old = json.load(open(os.path.join(HIST, "files-" + prev + ".json")))
    changed = [r for r, (_, _, h) in files.items() if old.get(r) != h]
    deleted = [r for r in old if r not in files]
    dsize = sum(files[r][1] for r in changed)
    delta = os.path.join(OUT, "Moku-Delta-v" + prev + "-to-v" + VERSION + ".zip")
    with zipfile.ZipFile(delta, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        z.writestr("moku-update.json", json.dumps({"app": "Moku", "version": VERSION, "from": prev, "delta": True, "delete": deleted,
                                                   "notes": NOTES, "size": dsize}, indent=2))
        for rel in changed:
            z.write(files[rel][0], "app/" + rel)
    write_sha(delta)
    print("wrote", delta, "-", len(changed), "changed files,", len(deleted), "removed,", round(os.path.getsize(delta) / 1e6, 1), "MB")
if not prevs:
    print("no earlier release history: no delta this time")

if not ONLY_DELTAS:
    json.dump({r: h for r, (_, _, h) in files.items()}, open(os.path.join(HIST, "files-" + VERSION + ".json"), "w"))
    print("remembered", len(files), "files for v" + VERSION)
