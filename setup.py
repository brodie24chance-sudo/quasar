"""Moku Setup: custom installer / uninstaller with its own UI (pywebview).

Install:    Moku-Setup.exe on its own. The app (about 130 MB) is packed inside the exe; the 5.6 GB model is
            downloaded during install, resumed if the connection drops, and checked against a SHA-256 hash.
            If BODDA-1.gguf sits next to the exe it is used instead, so an offline install still works.
Uninstall:  <install dir>\\Uninstall.exe --uninstall   (a copy of this same program)
"""
import ctypes
import hashlib
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import winreg
import zipfile

import requests
import webview

import updater

APP, PUBLISHER = "Moku", "Orlune"   # APP is the folder name (kept); people see "Orlune"
NAME = "Orlune"
try:
    from version import UPDATE_REPO, VERSION
except ImportError:
    VERSION, UPDATE_REPO = "1.0.0", ""
FROZEN = getattr(sys, "frozen", False)
SELF = sys.executable if FROZEN else os.path.abspath(__file__)
HERE = os.path.dirname(SELF)
BUNDLE = getattr(sys, "_MEIPASS", os.path.dirname(os.path.abspath(__file__)))
UI = os.path.join(BUNDLE, "setup_ui")
APP_ZIP = os.path.join(BUNDLE, "app.zip") if FROZEN else os.path.join(HERE, "build", "app.zip")
DEFAULT_DIR = os.path.join(os.environ.get("LOCALAPPDATA", os.path.expanduser("~")), "Programs", NAME)
REG_KEY = r"Software\Microsoft\Windows\CurrentVersion\Uninstall\Moku"
UNINSTALL = "--uninstall" in sys.argv
NO_WINDOW, DETACHED = 0x08000000, 0x00000008
OWNED = ("Orlune.exe", "Quasar.exe", "Moku.exe", "_internal", "resources", "Uninstall.exe")  # the only things the uninstaller removes from the folder

# The model, pinned to one exact commit so the bytes can never silently change.
MODEL_NAME = "BODDA-1.gguf"
MODEL_URL = os.environ.get("MOKU_MODEL_URL") or ("https://huggingface.co/lukey03/Qwen3.5-9B-abliterated-GGUF/resolve/"
                                                 "dac35c6385d79a6a9fe113d7a3b730348791d37f/Qwen3.5-9B-abliterated-Q4_K_M.gguf")
MODEL_SIZE = int(os.environ.get("MOKU_MODEL_SIZE") or 5627044704)
MODEL_SHA = os.environ.get("MOKU_MODEL_SHA") or "dba64d0e5cce0739e27535ee0a6b75249eb8006ce8b2d6c060e20750035c4695"

# Downloaded during install, in this order. The second file lets BODDA-1 read images.
FILES = [
    (MODEL_NAME, MODEL_URL, MODEL_SIZE, MODEL_SHA),
    ("BODDA-1.mmproj.gguf",
     "https://huggingface.co/lmstudio-community/Qwen3.5-9B-GGUF/resolve/1379f25c6b505a3fc737bd7818cb09389cf807c1/mmproj-Qwen3.5-9B-BF16.gguf",
     921704480, "330d17547bfdbcd0e7a0cb3f4b06b4ceeac0aaa1e449122d9d66ef957aeb74b3"),
]
FILES_SIZE = sum(f[2] for f in FILES)

state = {"phase": "idle", "done": 0, "total": 0, "file": "", "error": "", "dir": "", "speed": 0, "eta": 0, "note": "",
         "cancel": False}
window = None


def special_folder(csidl):
    buf = ctypes.create_unicode_buffer(260)
    ctypes.windll.shell32.SHGetFolderPathW(None, csidl, None, 0, buf)
    return buf.value


def shortcut_paths():
    return {"start": os.path.join(special_folder(0x02), NAME + ".lnk"), "desktop": os.path.join(special_folder(0x10), NAME + ".lnk")}


def make_shortcut(lnk, target):
    env = dict(os.environ, MOKU_LNK=lnk, MOKU_EXE=target, MOKU_DIR=os.path.dirname(target))
    ps = ("$s=(New-Object -ComObject WScript.Shell).CreateShortcut($env:MOKU_LNK);$s.TargetPath=$env:MOKU_EXE;"
          "$s.WorkingDirectory=$env:MOKU_DIR;$s.IconLocation=$env:MOKU_EXE;$s.Save()")
    subprocess.run(["powershell", "-NoProfile", "-NonInteractive", "-Command", ps], env=env, creationflags=NO_WINDOW,
                   capture_output=True, timeout=30)


def kill_app():
    r = subprocess.run(["taskkill", "/F", "/T", "/IM", "Orlune.exe", "/IM", "Quasar.exe", "/IM", "Moku.exe"], capture_output=True, creationflags=NO_WINDOW)
    if r.returncode == 0:
        time.sleep(2.5)  # give Windows a moment to release the files it had open


def remove_path(p):
    """Delete a file or folder, retrying while something still has it locked."""
    for _ in range(12):
        try:
            if os.path.isdir(p):
                shutil.rmtree(p)
            elif os.path.isfile(p):
                os.remove(p)
            return True
        except OSError:
            time.sleep(0.5)
    return not os.path.exists(p)


def installed_dir():
    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, REG_KEY) as k:
            return winreg.QueryValueEx(k, "InstallLocation")[0]
    except OSError:
        return ""


def app_size():
    try:
        with zipfile.ZipFile(APP_ZIP) as z:
            return sum(i.file_size for i in z.infolist())
    except Exception:
        return 0


def check_target(path):
    """Refuse folders we could damage: drive roots, or non-empty folders that are not an existing Moku install."""
    path = os.path.abspath(path)
    if len(path.rstrip("\\/")) <= 2 or os.path.dirname(path) == path:
        return "Pick a folder, not a whole drive."
    if os.path.isdir(path) and os.listdir(path) and not any(os.path.isfile(os.path.join(path, e)) for e in ("Orlune.exe", "Quasar.exe", "Moku.exe")):
        return "That folder already has other files in it. Pick an empty folder."
    return ""


# ------------------------------------------------------------------ model
class Cancelled(Exception):
    pass


def _hash_file(path, h, label):
    """Feed an existing file into a running hash (used when resuming), with progress."""
    size = os.path.getsize(path)
    state.update(phase="verify", done=0, total=size, file=label, speed=0, eta=0)
    with open(path, "rb") as f:
        while True:
            buf = f.read(8 * 1024 * 1024)
            if not buf:
                break
            h.update(buf)
            state["done"] += len(buf)


def _copy_model(src, part):
    """Offline install: copy a local BODDA-1.gguf, hashing it on the way."""
    h = hashlib.sha256()
    state.update(phase="download", done=0, total=MODEL_SIZE, file="copying " + MODEL_NAME, note="from the setup folder")
    with open(src, "rb") as f, open(part, "wb") as out:
        while True:
            buf = f.read(8 * 1024 * 1024)
            if not buf:
                break
            out.write(buf)
            h.update(buf)
            state["done"] += len(buf)
    return h


def _download_model(part):
    """Download with resume, automatic retries and an incremental SHA-256."""
    h = hashlib.sha256()
    have = os.path.getsize(part) if os.path.exists(part) else 0
    if have > MODEL_SIZE:
        os.remove(part)
        have = 0
    if have:
        _hash_file(part, h, "checking the part already downloaded")
    attempt, last_err = 0, ""
    while have < MODEL_SIZE:
        if attempt >= 6:
            raise RuntimeError(f"The download keeps failing ({last_err}). Check your internet and run Setup again; "
                               "it will continue where it stopped.")
        if attempt:
            state["note"] = f"connection dropped, retrying ({attempt}/5)"
            time.sleep(min(30, 2 ** attempt))
        attempt += 1
        try:
            headers = {"User-Agent": "Moku-Setup/" + VERSION}
            if have:
                headers["Range"] = f"bytes={have}-"
            with requests.get(MODEL_URL, headers=headers, stream=True, timeout=(15, 60)) as r:
                if r.status_code == 404:
                    raise RuntimeError("The model file is no longer available online. Put BODDA-1.gguf next to "
                                       "Orlune-Setup.exe and run it again to install offline.")
                if have and r.status_code != 206:  # server ignored the resume request: start over cleanly
                    have, h = 0, hashlib.sha256()
                r.raise_for_status()
                state.update(phase="download", total=MODEL_SIZE, done=have, file="downloading " + MODEL_NAME, note="")
                t0, d0 = time.time(), have
                with open(part, "ab" if have else "wb") as out:
                    for chunk in r.iter_content(1024 * 1024):
                        if state["cancel"]:
                            raise Cancelled()
                        out.write(chunk)
                        h.update(chunk)
                        have += len(chunk)
                        state["done"] = have
                        dt = time.time() - t0
                        if dt > 1:
                            state["speed"] = (have - d0) / dt
                            state["eta"] = int((MODEL_SIZE - have) / max(state["speed"], 1))
                if have > d0:
                    attempt = 0  # progress was made: reset the retry budget
        except (Cancelled, RuntimeError):
            raise
        except Exception as e:  # dropped connection, timeout, DNS...
            last_err = type(e).__name__
            have = os.path.getsize(part) if os.path.exists(part) else 0
            h = hashlib.sha256()
            if have:
                _hash_file(part, h, "checking the part already downloaded")
    return h


def ensure_all(target):
    """Fetch every file in FILES (the helpers below work on the MODEL_* globals, one file at a time)."""
    global MODEL_NAME, MODEL_URL, MODEL_SIZE, MODEL_SHA
    for name, url, size, sha in FILES:
        MODEL_NAME, MODEL_URL, MODEL_SIZE, MODEL_SHA = name, url, size, sha
        ensure_model(target)
    MODEL_NAME, MODEL_URL, MODEL_SIZE, MODEL_SHA = FILES[0]


def ensure_model(target):
    res = os.path.join(target, "resources")
    os.makedirs(res, exist_ok=True)
    final, part = os.path.join(res, MODEL_NAME), os.path.join(res, MODEL_NAME + ".part")
    if os.path.isfile(final) and os.path.getsize(final) == MODEL_SIZE:
        return  # already there (update or reinstall): never download it twice
    local = os.path.join(HERE, MODEL_NAME)
    if os.path.isfile(local) and os.path.getsize(local) == MODEL_SIZE:
        h = _copy_model(local, part)
    else:
        h = _download_model(part)
    state.update(phase="verify", file="verifying the model", note="")
    if h.hexdigest() != MODEL_SHA:
        os.remove(part)
        raise RuntimeError("The model failed its integrity check and was deleted. Run Setup again to download it fresh.")
    # Windows Defender often scans a freshly written multi-GB file and holds it for a while: wait it out.
    for i in range(120):
        try:
            os.replace(part, final)
            return
        except PermissionError:
            state["note"] = "waiting for the virus scanner to finish checking the file"
            time.sleep(1)
    raise RuntimeError("Windows kept the model file locked (usually the virus scanner). Run Setup again in a minute; "
                       "it will not download it again.")


# ------------------------------------------------------------------ the app itself (downloaded from the GitHub release)
ONLINE = {"info": None}


def local_update_zip():
    """A Moku-Update-vX.zip next to Setup.exe: install from it without the internet."""
    best = None
    try:
        for n in os.listdir(HERE):
            if updater.ASSET_RE.match(n):
                m, err = updater.read_manifest(os.path.join(HERE, n))
                if not err and (best is None or updater.vtuple(m["version"]) > best[0]):
                    best = (updater.vtuple(m["version"]), os.path.join(HERE, n))
    except OSError:
        pass
    return best[1] if best else ""


def prefer_newest(local):
    """A zip next to Setup is only used when it is at least as new as the newest online release (or GitHub is unreachable).
    Otherwise an old Moku-Update zip left in Downloads would install an old version."""
    if not local:
        return ""
    try:
        info = updater.latest_release(UPDATE_REPO, "0")
        mine = updater.read_manifest(local)[0]["version"]
        if info.get("ok") and updater.vtuple(info["version"]) > updater.vtuple(mine):
            return ""
    except Exception:
        pass
    return local


def lookup_online():
    """Ask GitHub which release Setup would install (cached; only used to show sizes)."""
    ONLINE["info"] = updater.latest_release(UPDATE_REPO, "0")


def fetch_app_zip():
    """Download and checksum-verify the newest Moku-Update zip from the GitHub release."""
    state.update(phase="download", done=0, total=0, file="finding the latest Orlune", note="", speed=0, eta=0)
    info = updater.latest_release(UPDATE_REPO, "0")
    if not info.get("ok"):
        raise RuntimeError(info.get("error", "Couldn't find Orlune online.") + " Or download Moku-Update-vX.zip from the "
                           "releases page, put it next to Orlune-Setup.exe and run Setup again.")
    state.update(file="downloading Orlune v" + info["version"], total=info["size"])
    t0 = time.time()

    def prog(done, total):
        if state["cancel"]:
            raise Cancelled()
        dt = time.time() - t0
        state.update(done=done, total=total or info["size"])
        if dt > 1:
            state["speed"] = done / dt
            state["eta"] = int(((total or info["size"]) - done) / max(state["speed"], 1))

    return updater.download_verified(info, os.path.join(tempfile.gettempdir(), "moku-setup-dl"), prog)


# ------------------------------------------------------------------ install / uninstall
def do_install(target, desktop):
    try:
        target = os.path.abspath(target)
        err = check_target(target)
        if err:
            raise RuntimeError(err)
        zip_path = APP_ZIP
        if not os.path.isfile(zip_path):  # the small Setup has no app inside: use a zip next to it, else download it
            zip_path = prefer_newest(local_update_zip()) or fetch_app_zip()
        state.update(phase="copy", done=0, total=0, file="")
        kill_app()
        os.makedirs(target, exist_ok=True)
        with zipfile.ZipFile(zip_path) as z:
            is_update = updater.MANIFEST in z.namelist()
            items = [i for i in z.infolist() if not i.is_dir() and (i.filename.startswith("app/") or not is_update)]
            total = sum(i.file_size for i in items)
            final = os.path.join(target, "resources", MODEL_NAME)
            have = os.path.getsize(final) if os.path.isfile(final) else 0
            if not have and os.path.isfile(final + ".part"):
                have = os.path.getsize(final + ".part")
            need = total + max(0, MODEL_SIZE - have) + sum(f[2] for f in FILES[1:])
            free = shutil.disk_usage(target).free
            if need > free - 300 * 1024 * 1024:
                raise RuntimeError(f"Not enough disk space. Needs {need / 1e9:.1f} GB, {free / 1e9:.1f} GB free.")
            state.update(phase="copy", total=total, done=0, dir=target, file="")
            root = os.path.abspath(target) + os.sep
            for info in items:
                rel = info.filename[4:] if is_update else (info.filename.replace("\\", "/").split("/", 1)[-1] if "/" in info.filename else info.filename)
                dest = os.path.abspath(os.path.join(target, rel))
                if not dest.startswith(root):
                    continue  # never write outside the install folder
                os.makedirs(os.path.dirname(dest), exist_ok=True)
                state["file"] = rel
                with z.open(info) as src, open(dest, "wb") as out:
                    while True:
                        buf = src.read(4 * 1024 * 1024)
                        if not buf:
                            break
                        out.write(buf)
                        state["done"] += len(buf)
        if os.path.isfile(os.path.join(target, "Orlune.exe")):  # the old names only exist for old installs' updaters
            for old in ("Quasar.exe", "Moku.exe"):
                try:
                    os.remove(os.path.join(target, old))
                except OSError:
                    pass
        ensure_all(target)
        state.update(phase="finish", file="shortcuts")
        exe = os.path.join(target, "Orlune.exe")
        unins = os.path.join(target, "Uninstall.exe")
        if FROZEN:
            shutil.copy2(SELF, unins)
        links = shortcut_paths()
        make_shortcut(links["start"], exe)
        if desktop:
            make_shortcut(links["desktop"], exe)
        with winreg.CreateKey(winreg.HKEY_CURRENT_USER, REG_KEY) as k:
            for name, val in (("DisplayName", NAME), ("DisplayVersion", VERSION), ("Publisher", PUBLISHER),
                              ("InstallLocation", target), ("DisplayIcon", exe),
                              ("UninstallString", f'"{unins}" --uninstall')):
                winreg.SetValueEx(k, name, 0, winreg.REG_SZ, val)
            winreg.SetValueEx(k, "NoModify", 0, winreg.REG_DWORD, 1)
            winreg.SetValueEx(k, "NoRepair", 0, winreg.REG_DWORD, 1)
            winreg.SetValueEx(k, "EstimatedSize", 0, winreg.REG_DWORD, int((total + MODEL_SIZE) / 1024))
        state.update(phase="done", file="")
    except Cancelled:
        state.update(phase="cancelled", file="")
    except Exception as e:
        state.update(phase="error", error=str(e))
    finally:
        shutil.rmtree(os.path.join(tempfile.gettempdir(), "moku-setup-dl"), ignore_errors=True)


def do_uninstall(remove_data):
    try:
        target = installed_dir() or (HERE if any(os.path.isfile(os.path.join(HERE, e)) for e in ("Orlune.exe", "Quasar.exe", "Moku.exe")) else "")
        state.update(phase="copy", total=4, done=0, dir=target)
        kill_app()
        if target and any(os.path.isfile(os.path.join(target, e)) for e in ("Orlune.exe", "Quasar.exe", "Moku.exe")):
            for name in OWNED:
                p = os.path.join(target, name)
                state["file"] = name
                if os.path.abspath(p) == os.path.abspath(SELF):
                    continue  # this running program is removed after it exits
                if not remove_path(p):
                    raise RuntimeError(f"Could not remove {name}. Close anything using it and try again.")
                state["done"] += 1
        old = [os.path.join(os.path.dirname(p), n) for p in shortcut_paths().values() for n in ("Moku.lnk", "Quasar.lnk")]  # from before the renames
        for lnk in list(shortcut_paths().values()) + old:
            if os.path.isfile(lnk):
                os.remove(lnk)
        try:
            winreg.DeleteKey(winreg.HKEY_CURRENT_USER, REG_KEY)
        except OSError:
            pass
        if remove_data:
            for base in (os.environ.get("APPDATA"), os.environ.get("LOCALAPPDATA")):
                if base:
                    shutil.rmtree(os.path.join(base, APP), ignore_errors=True)
        state.update(phase="done", file="")
    except Exception as e:
        state.update(phase="error", error=str(e))


BUSY = ("copy", "verify", "finish")


class Api:
    def info(self):
        d = installed_dir()
        has_model = bool(d) and os.path.isfile(os.path.join(d, "resources", MODEL_NAME))
        local = os.path.isfile(os.path.join(HERE, MODEL_NAME))
        bundled = os.path.isfile(APP_ZIP) or bool(local_update_zip())
        o = ONLINE["info"] or {}
        app_dl = 0 if bundled else (o.get("size") or 130 * 1024 * 1024)
        return {"mode": "uninstall" if UNINSTALL else "install", "version": VERSION, "dir": d or DEFAULT_DIR,
                "payload": True, "size": (app_size() if bundled else int(app_dl * 3)) + FILES_SIZE,
                "download": app_dl + sum(f[2] for f in FILES if not (d and os.path.isfile(os.path.join(d, "resources", f[0])))
                                and not (f[0] == MODEL_NAME and local)), "upgrade": bool(d)}

    def pick_folder(self):
        picked = window.create_file_dialog(webview.FOLDER_DIALOG)
        if not picked:
            return ""
        folder = picked[0] if isinstance(picked, (list, tuple)) else picked
        return folder if os.path.basename(os.path.normpath(folder)).lower() in ("moku", "quasar", "orlune") else os.path.join(folder, NAME)

    def check(self, path):
        return check_target(path)

    def install(self, path, desktop):
        if state["phase"] in BUSY + ("download",):
            return False
        state.update(phase="copy", done=0, total=0, error="", cancel=False, note="")
        threading.Thread(target=do_install, args=(path, bool(desktop)), daemon=True).start()
        return True

    def uninstall(self, remove_data):
        if state["phase"] in BUSY:
            return False
        state.update(phase="copy", done=0, total=0, error="")
        threading.Thread(target=do_uninstall, args=(bool(remove_data),), daemon=True).start()
        return True

    def progress(self):
        return dict(state)

    def cancel(self):
        state["cancel"] = True
        return True

    def launch(self):
        exe = os.path.join(state["dir"], "Orlune.exe")
        if not os.path.isfile(exe):
            exe = os.path.join(state["dir"], "Moku.exe")
        if os.path.isfile(exe):
            subprocess.Popen([exe], cwd=state["dir"], creationflags=DETACHED)
        window.destroy()

    def close(self):
        if state["phase"] in BUSY:
            return False
        state["cancel"] = True  # a download in progress stops; running Setup again resumes it
        window.destroy()
        return True


def cleanup_self():
    """After an uninstall, remove this program and the now-empty folder once it has exited."""
    if UNINSTALL and FROZEN and state["phase"] == "done":
        for flags in (NO_WINDOW | 0x00000200 | 0x01000000, NO_WINDOW | 0x00000200):  # hidden console, outlives us
            try:
                subprocess.Popen(f'cmd /c ping -n 5 127.0.0.1 >nul & del /f /q "{SELF}" & rmdir "{HERE}"',
                                 creationflags=flags, cwd=os.environ.get("TEMP", "C:\\"), close_fds=True,
                                 stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
                break
            except OSError:
                continue


def silent():
    """Moku-Setup.exe --silent [--dir PATH]: install without a window. Progress goes to --log PATH if given."""
    args = sys.argv
    target = args[args.index("--dir") + 1] if "--dir" in args else (installed_dir() or DEFAULT_DIR)
    log = args[args.index("--log") + 1] if "--log" in args else None
    t = threading.Thread(target=do_install, args=(target, False), daemon=True)
    state["phase"] = "copy"
    t.start()
    while t.is_alive():
        t.join(2)
        if log:
            with open(log, "w", encoding="utf-8") as f:
                f.write(f'{state["phase"]} {state["done"]} {state["total"]} {state["note"]}\n')
    if log:
        with open(log, "w", encoding="utf-8") as f:
            f.write(f'{state["phase"]} {state["error"]}\n')
    sys.exit(0 if state["phase"] == "done" else 1)


def main():
    global window
    if "--silent" in sys.argv and not UNINSTALL:
        return silent()
    if not UNINSTALL and not os.path.isfile(APP_ZIP):
        threading.Thread(target=lookup_online, daemon=True).start()
    window = webview.create_window("Orlune Setup", os.path.join(UI, "index.html"), js_api=Api(), width=640, height=460,
                                   resizable=False, frameless=True, easy_drag=True, background_color="#050506")
    webview.start()
    cleanup_self()


if __name__ == "__main__":
    main()
