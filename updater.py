"""Moku update zips: Moku-Update-vX.Y.Z.zip = moku-update.json + app/<files>.

Installing: unpack app/ to a staging folder (every file is CRC-checked by zipfile), then hand over to a small
hidden script that waits for Moku to close, copies the staging folder over the install folder, and starts Moku
again. Accounts, chats and models live outside the install folder, so they are never touched."""
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import threading
import zipfile

import requests

CREATE_NO_WINDOW, DETACHED = 0x08000000, 0x00000008
MANIFEST = "moku-update.json"


def vtuple(v):
    try:
        return tuple(int(x) for x in str(v).split("."))
    except ValueError:
        return (0,)


def read_manifest(path):
    """Return (manifest, error)."""
    if not path or not os.path.isfile(path):
        return None, "File not found."
    if not path.lower().endswith(".zip"):
        return None, "That is not a Moku update. Updates are .zip files named Moku-Update-v….zip."
    try:
        with zipfile.ZipFile(path) as z:
            names = set(z.namelist())
            if MANIFEST not in names:
                return None, "That zip is not a Moku update (no moku-update.json inside)."
            m = json.loads(z.read(MANIFEST).decode("utf-8"))
            if m.get("app") != "Moku" or not m.get("version"):
                return None, "That zip is not a Moku update."
            if not isinstance(m["version"], str) or not VERSION_RE.match(m["version"]) or (m.get("from") is not None and not VERSION_RE.match(str(m["from"]))):
                return None, "That update has an invalid version number, so it was not opened."
            if not m.get("delta") and not any(n in ("app/Orlune.exe", "app/Quasar.exe", "app/Moku.exe") for n in names):
                return None, "This update is incomplete (the program file is missing)."
            if m.get("delta") and not m.get("from"):
                return None, "This partial update has no starting version."
            return m, ""
    except zipfile.BadZipFile:
        return None, "This zip is damaged. Download the update again."


# ---- online updates: GitHub Releases ------------------------------------------------------------------------------
# Moku only talks to GitHub when the user clicks "Check for updates" (or switched on the check at start-up). Nothing
# about the user is sent. The release must carry Moku-Update-vX.Y.Z.zip and Moku-Update-vX.Y.Z.zip.sha256; the
# download is refused unless its SHA-256 matches, and every redirect must stay on GitHub's own hosts.
REPO_RE = re.compile(r"^[A-Za-z0-9_.-]{1,100}/[A-Za-z0-9_.-]{1,100}$")
ASSET_RE = re.compile(r"^Moku-Update-v(\d+(?:\.\d+){1,3})\.zip$")
DELTA_RE = re.compile(r"^Moku-Delta-v(\d+(?:\.\d+){1,3})-to-v(\d+(?:\.\d+){1,3})\.zip$")
VERSION_RE = re.compile(r"^\d{1,4}(?:\.\d{1,4}){1,3}$")  # the version ends up in a script, so digits and dots only
SAFE_REL = re.compile(r"^[\w .\-+()\[\]@,]+(?:/[\w .\-+()\[\]@,]+)*$")
HOSTS = ("github.com", "api.github.com", "githubusercontent.com")
UA = {"User-Agent": "Moku-updater", "Accept": "application/vnd.github+json"}


def _api_base():
    return os.environ.get("MOKU_UPDATE_API", "https://api.github.com").rstrip("/")  # tests point this at a local server


def _host_ok(url):
    from urllib.parse import urlparse
    p = urlparse(url)
    base = urlparse(_api_base())
    if p.hostname == base.hostname and p.port == base.port and p.scheme == base.scheme and base.hostname in ("127.0.0.1", "localhost"):
        return True
    return p.scheme == "https" and bool(p.hostname) and any(p.hostname == h or p.hostname.endswith("." + h) for h in HOSTS)


def _release_notes(body):
    return [re.sub(r"^[-*+]\s+", "", ln.strip()) for ln in (body or "").splitlines() if re.match(r"^\s*[-*+]\s+\S", ln)][:12]


def latest_release(repo, current):
    """Ask GitHub for the newest release. Returns {ok, newer, version, notes, size, url, sha_url} or {ok: False, error}."""
    repo = (repo or "").strip()
    if not repo:
        return {"ok": False, "error": "No update source is set. Put your GitHub repo (owner/name) in Settings > Updates.", "setup": True}
    if not REPO_RE.match(repo):
        return {"ok": False, "error": "The update source must look like owner/name.", "setup": True}
    try:
        r = requests.get(f"{_api_base()}/repos/{repo}/releases/latest", headers=UA, timeout=8)
    except requests.RequestException:
        return {"ok": False, "error": "Couldn't reach GitHub. Check the internet connection and try again."}
    if r.status_code == 404:
        return {"ok": False, "error": "No release found in that repo yet (or it is private)."}
    if r.status_code != 200:
        return {"ok": False, "error": f"GitHub answered with an error ({r.status_code}). Try again later."}
    try:
        j = r.json()
        asset = next((a for a in j.get("assets", []) if ASSET_RE.match(a.get("name", ""))), None)
        if not asset:
            return {"ok": False, "error": "The latest release has no Moku-Update zip attached."}
        sha = next((a for a in j.get("assets", []) if a.get("name") == asset["name"] + ".sha256"), None)
        ver = ASSET_RE.match(asset["name"]).group(1)
        info = {"ok": True, "version": ver, "current": current, "newer": vtuple(ver) > vtuple(current), "same": vtuple(ver) == vtuple(current),
                "notes": _release_notes(j.get("body")), "required": bool(re.search(r"\[required\]", j.get("body") or "", re.I)), "size": int(asset.get("size") or 0), "name": asset["name"],
                "url": asset.get("browser_download_url", ""), "sha_url": (sha or {}).get("browser_download_url", ""), "remote": True}
    except (ValueError, KeyError, TypeError):
        return {"ok": False, "error": "GitHub sent something Moku could not read."}
    if not info["sha_url"]:
        return {"ok": False, "error": "The release has no .sha256 file, so Moku will not install it."}
    # a small "changed files only" update that starts from exactly the version we have
    try:
        for a in j.get("assets", []):
            m = DELTA_RE.match(a.get("name", ""))
            dsha = next((x for x in j.get("assets", []) if x.get("name") == a["name"] + ".sha256"), None)
            if m and m.group(1) == current and m.group(2) == ver and dsha:
                d = {"name": a["name"], "url": a.get("browser_download_url", ""), "sha_url": dsha.get("browser_download_url", ""), "size": int(a.get("size") or 0)}
                if _host_ok(d["url"]) and _host_ok(d["sha_url"]):
                    info["delta"], info["full_size"], info["size"] = d, info["size"], d["size"]
    except (ValueError, KeyError, TypeError):
        pass
    if not (_host_ok(info["url"]) and _host_ok(info["sha_url"])):
        return {"ok": False, "error": "The release points outside GitHub, so Moku will not download it."}
    return info


def find_local_update(current, folders):
    """An update zip that is already on this PC (Downloads, Desktop, a USB stick, the updates folder): the newest one that is
    newer than this version AND has its .sha256 file beside it with a matching hash. Works with no internet at all."""
    best = None
    for folder in folders:
        try:
            names = os.listdir(folder)
        except OSError:
            continue
        for n in names:
            m = ASSET_RE.match(n)
            if not m or vtuple(m.group(1)) <= vtuple(current):
                continue
            p, sha_file = os.path.join(folder, n), os.path.join(folder, n) + ".sha256"
            if not os.path.isfile(p) or not os.path.isfile(sha_file):
                continue
            try:
                want = open(sha_file, encoding="utf-8").read().split()[0].strip().lower()
                h = hashlib.sha256()
                with open(p, "rb") as f:
                    for chunk in iter(lambda: f.read(1 << 20), b""):
                        h.update(chunk)
            except (OSError, IndexError):
                continue
            if h.hexdigest() != want:
                continue
            if not best or vtuple(m.group(1)) > vtuple(best["version"]):
                best = {"ok": True, "version": m.group(1), "path": p, "name": n, "size": os.path.getsize(p), "folder": folder}
    return best or {"ok": False}


def download_verified(info, dest_dir, progress):
    """Download info['url'] into dest_dir, check its SHA-256 against info['sha_url'], return the zip path. progress(done, total)."""
    os.makedirs(dest_dir, exist_ok=True)
    name = os.path.basename(info["name"])
    if not (ASSET_RE.match(name) or DELTA_RE.match(name)):
        raise RuntimeError("Unexpected file name in the release.")
    if not (_host_ok(info["url"]) and _host_ok(info["sha_url"])):
        raise RuntimeError("The release points outside GitHub, so Moku will not download it.")
    try:
        want = requests.get(info["sha_url"], headers={"User-Agent": UA["User-Agent"]}, timeout=15)
        want.raise_for_status()
    except requests.RequestException:
        raise RuntimeError("Couldn't download the checksum. Check the internet connection and try again.")
    if not _host_ok(want.url):
        raise RuntimeError("The checksum came from outside GitHub.")
    m = re.search(r"\b([0-9a-fA-F]{64})\b", want.text)
    if not m:
        raise RuntimeError("The checksum file is not valid.")
    expect = m.group(1).lower()
    part, final = os.path.join(dest_dir, name + ".part"), os.path.join(dest_dir, name)
    for p in (part, final):
        if os.path.exists(p):
            os.remove(p)
    h = hashlib.sha256()
    try:
        with requests.get(info["url"], headers={"User-Agent": UA["User-Agent"]}, stream=True, timeout=20) as r:
            r.raise_for_status()
            if not _host_ok(r.url) or not all(_host_ok(x.headers.get("Location", r.url)) for x in r.history):
                raise RuntimeError("The download was redirected outside GitHub, so Moku stopped.")
            total = int(r.headers.get("Content-Length") or info.get("size") or 0)
            if total and shutil.disk_usage(dest_dir).free < total * 3:
                raise RuntimeError("Not enough disk space to download the update.")
            done = 0
            with open(part, "wb") as out:
                for chunk in r.iter_content(1024 * 1024):
                    if chunk:
                        out.write(chunk); h.update(chunk); done += len(chunk)
                        progress(done, total)
    except requests.RequestException:
        raise RuntimeError("The download was interrupted. Check the internet connection and try again.")
    if h.hexdigest() != expect:
        os.remove(part)
        raise RuntimeError("The download did not match its checksum, so it was thrown away. Nothing was changed.")
    os.replace(part, final)
    return final


class Installer:
    def __init__(self, app_dir, staging, current_version):
        self.app_dir, self.staging, self.current = app_dir, staging, current_version
        self.state = {"phase": "idle", "done": 0, "total": 0, "file": "", "error": "", "version": ""}
        self.remote, self.deletes, self.delta = None, [], False

    def check(self, path):
        m, err = read_manifest(path)
        if err:
            return {"ok": False, "error": err}
        if m.get("delta") and m.get("from") != self.current:
            return {"ok": False, "error": f"This is a partial update for Moku v{m.get('from')}, but you have v{self.current}. Use the full Moku-Update zip instead."}
        newer = vtuple(m["version"]) > vtuple(self.current)
        same = vtuple(m["version"]) == vtuple(self.current)
        return {"ok": True, "path": path, "version": m["version"], "current": self.current, "notes": m.get("notes", []),
                "size": m.get("size", 0), "newer": newer, "same": same,
                "frozen": getattr(sys, "frozen", False)}

    def latest(self, repo):
        """Look for a newer release online; remember it so the install step only ever uses what was checked."""
        info = latest_release(repo, self.current)
        self.remote = info if info.get("ok") else None
        return info

    def start_remote(self):
        if self.state["phase"] in ("download", "unpack", "verify") or not self.remote:
            return False
        info = self.remote
        self.state.update(phase="download", done=0, total=info.get("size", 0), error="", file=info.get("name", ""), version=info["version"])
        threading.Thread(target=self._remote_run, args=(info,), daemon=True).start()
        return True

    def _remote_run(self, info):
        dest = os.path.join(os.path.dirname(self.staging), "update-download")
        tries = ([info["delta"]] if info.get("delta") else []) + [info]  # the small update first, the full one if it fails
        for n, item in enumerate(tries):
            path = None
            try:
                self.state.update(phase="download", done=0, total=item.get("size", 0), file=item.get("name", ""), error="")
                path = download_verified(item, dest, lambda d, t: self.state.update(done=d, total=t or item.get("size", 0)))
                self.state.update(phase="verify", done=0, total=0, file="")
                self._run(path)
            except Exception as e:
                self.state.update(phase="error", error=str(e))
            finally:
                if path:
                    try:
                        os.remove(path)
                    except OSError:
                        pass
            if self.state["phase"] != "error" or n == len(tries) - 1:
                return

    def start(self, path):
        if self.state["phase"] in ("download", "unpack", "verify"):
            return False
        self.state.update(phase="verify", done=0, total=0, error="", file="")
        threading.Thread(target=self._run, args=(path,), daemon=True).start()
        return True

    def _run(self, path):
        try:
            m, err = read_manifest(path)
            if err:
                raise RuntimeError(err)
            self.state["version"] = m["version"]
            self.deletes = []
            if m.get("delta"):
                if m.get("from") != self.current:
                    raise RuntimeError(f"This partial update is for v{m.get('from')}, but you have v{self.current}.")
                # files the new version no longer has; only plain relative paths inside the app folder, never models
                self.deletes = [r for r in m.get("delete", []) if isinstance(r, str) and SAFE_REL.match(r)
                                and ".." not in r.split("/") and not r.lower().endswith((".gguf", ".part"))]
            self.delta = bool(m.get("delta"))
            shutil.rmtree(self.staging, ignore_errors=True)
            os.makedirs(self.staging, exist_ok=True)
            root = os.path.abspath(self.staging) + os.sep
            with zipfile.ZipFile(path) as z:
                items = [i for i in z.infolist() if i.filename.startswith("app/") and not i.is_dir()]
                self.state.update(phase="unpack", total=sum(i.file_size for i in items), done=0)
                free = shutil.disk_usage(self.staging).free
                if self.state["total"] * 2 > free:
                    raise RuntimeError("Not enough disk space to install the update.")
                for info in items:
                    rel = info.filename[4:]
                    dest = os.path.abspath(os.path.join(self.staging, rel))
                    if not dest.startswith(root) or rel.lower().endswith((".gguf", ".part")):
                        continue  # never write outside staging; models are never part of an update
                    os.makedirs(os.path.dirname(dest), exist_ok=True)
                    self.state["file"] = rel
                    with z.open(info) as src, open(dest, "wb") as out:  # zipfile checks each file's CRC as it reads
                        while True:
                            buf = src.read(4 * 1024 * 1024)
                            if not buf:
                                break
                            out.write(buf)
                            self.state["done"] += len(buf)
            if not self.delta and not any(os.path.isfile(os.path.join(self.staging, e)) for e in ("Orlune.exe", "Quasar.exe", "Moku.exe")):
                raise RuntimeError("This update is incomplete.")
            self.state.update(phase="ready", file="")
        except zipfile.BadZipFile:
            self.state.update(phase="error", error="This zip is damaged. Download the update again.")
        except Exception as e:
            self.state.update(phase="error", error=str(e))

    def handover(self):
        """Start the hidden swap script. The caller must close Moku right after this returns True."""
        if self.state["phase"] != "ready":
            return False
        script = os.path.join(os.path.dirname(self.staging), "apply-update.cmd")
        # restart under the newest name the app folder will have after the copy
        exe = next((os.path.join(self.app_dir, n) for n in ("Orlune.exe", "Quasar.exe", "Moku.exe")
                    if os.path.isfile(os.path.join(self.staging, n)) or os.path.isfile(os.path.join(self.app_dir, n))),
                   os.path.join(self.app_dir, "Orlune.exe"))
        ver = self.state["version"]
        if not VERSION_RE.match(str(ver)):
            self.state.update(phase="error", error="Invalid version number in the update.")
            return False
        lines = [
            "@echo off",
            f"set PID={os.getpid()}",
            ":wait",
            'tasklist /FI "PID eq %PID%" 2>nul | find "%PID%" >nul && (ping -n 2 127.0.0.1 >nul & goto wait)',
            "ping -n 3 127.0.0.1 >nul",
            f'robocopy "{self.staging}" "{self.app_dir}" /E /R:10 /W:1 /NFL /NDL /NJH /NJS /NP >nul',
            *[f'del /f /q "{os.path.join(self.app_dir, *r.split("/"))}" >nul 2>&1' for r in self.deletes],
            f'reg query "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Moku" >nul 2>&1 && '
            f'reg add "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Moku" /v DisplayVersion /d {ver} /f >nul',
            f'rmdir /S /Q "{self.staging}"',
            f'start "" "{exe}" --updated {ver}',
            '(goto) 2>nul & del "%~f0"',
        ]
        with open(script, "w", encoding="ascii", errors="ignore", newline="\r\n") as f:
            f.write("\n".join(lines) + "\n")
        return spawn_hidden(["cmd", "/c", script], os.path.dirname(self.staging))


def spawn_hidden(cmd, cwd):
    """Start a hidden helper that outlives Moku. It needs its own (hidden) console, so no DETACHED_PROCESS,
    and it breaks away from any job Moku runs in so it is not killed when Moku closes."""
    NEW_GROUP, BREAKAWAY = 0x00000200, 0x01000000
    for flags in (CREATE_NO_WINDOW | NEW_GROUP | BREAKAWAY, CREATE_NO_WINDOW | NEW_GROUP):
        try:
            subprocess.Popen(cmd, creationflags=flags, cwd=cwd, close_fds=True,
                             stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            return True
        except OSError:
            continue
    return False
