"""Moku - offline desktop chat app (pywebview + bundled llama.cpp server)."""
import atexit
import base64
import ctypes
import json
import os
import re
import shutil
import socket
import subprocess
import sys
import threading
import time

import requests
import webview

import auth as authmod
import fetcher
import parallel
import ggufinfo
import specs
import docread
from gpumem import GPU
import mcp_client
import ocr
import screen
import voice
import imagegen
import kb as kbmod
import runner as runnermod
import updater
import webtools
from version import NOTES as VERSION_NOTES
from version import VERSION as APP_VERSION
from version import UPDATE_REPO

APP_NAME = "Moku"            # internal: data folder, exe and update file names stay the same
DISPLAY_NAME = "Orlune"      # what people see
FROZEN = getattr(sys, "frozen", False)
APP_DIR = os.path.dirname(sys.executable) if FROZEN else os.path.dirname(os.path.abspath(__file__))
UI_DIR = os.path.join(getattr(sys, "_MEIPASS", APP_DIR), "ui")
RES_DIR = os.path.join(APP_DIR, "resources")
SERVER_EXE = os.path.join(RES_DIR, "llama-server.exe")
DATA_DIR = os.path.join(os.environ.get("APPDATA", APP_DIR), APP_NAME)
MODELS_DIR = os.path.join(os.environ.get("LOCALAPPDATA", DATA_DIR), APP_NAME, "models")
LEGACY_FILE = os.path.join(DATA_DIR, "chats.json")
LOG_FILE = os.path.join(DATA_DIR, "server.log")
SD_DIR = os.path.join(RES_DIR, "sd")
IMAGE_MODELS_DIR = os.path.join(os.environ.get("LOCALAPPDATA", DATA_DIR), APP_NAME, "image-models")
SD_LOG = os.path.join(DATA_DIR, "image-engine.log")
# Vision add-on for BODDA-1: lives next to the model as <model>.mmproj.gguf
VISION = {"name": "BODDA-1.mmproj.gguf", "size": 921704480,
          "sha": "330d17547bfdbcd0e7a0cb3f4b06b4ceeac0aaa1e449122d9d66ef957aeb74b3",
          "url": "https://huggingface.co/lmstudio-community/Qwen3.5-9B-GGUF/resolve/1379f25c6b505a3fc737bd7818cb09389cf807c1/mmproj-Qwen3.5-9B-BF16.gguf"}
_OLD = os.path.join(os.environ.get("APPDATA", APP_DIR), "MyLocal" + "AI")
if os.path.isdir(_OLD) and not os.path.isdir(DATA_DIR):
    try:
        os.rename(_OLD, DATA_DIR)
    except OSError:
        pass
os.makedirs(DATA_DIR, exist_ok=True)
os.makedirs(MODELS_DIR, exist_ok=True)

CREATE_NO_WINDOW = 0x08000000
NGL_ATTEMPTS = [-1, 20, 0]  # auto-fit to free VRAM (GPU + RAM when the model is bigger) -> partial GPU -> CPU only
LOAD_TIMEOUT = 600
HF = "https://huggingface.co"
UA = {"User-Agent": "Moku/1.0"}


# ---------------------------------------------------------------- models on disk
def _is_loadable(name):
    n = name.lower()
    if not n.endswith(".gguf") or "mmproj" in n or ".part" in n or ".draft." in n:
        return False
    m = re.search(r"-(\d{5})-of-\d{5}", n)
    return m is None or m.group(1) == "00001"


SPLIT = re.compile(r"-(\d{5})-of-(\d{5})\.gguf$", re.I)


def split_parts(name):
    """Every file that makes up this model, part 1 first. A big model is often cut into several files."""
    m = SPLIT.search(name)
    if not m or not 1 < int(m.group(2)) <= 200:
        return [name]
    return [f"{name[:m.start()]}-{i:05d}-of-{m.group(2)}.gguf" for i in range(1, int(m.group(2)) + 1)]


def missing_message(path):
    """Empty when every part is on disk, else what to tell the person."""
    parts = split_parts(path)
    gone = [i for i, p in enumerate(parts, 1) if not os.path.isfile(p)]
    if not gone:
        return ""
    return (f"Part {', '.join(map(str, gone))} of {len(parts)} of this model is missing. "
            "Open Models and download it again to finish it.")


def list_local_models():
    out = []
    for folder, src in ((RES_DIR, "bundled"), (MODELS_DIR, "downloaded")):
        if not os.path.isdir(folder):
            continue
        for f in sorted(os.listdir(folder)):
            p = os.path.join(folder, f)
            if os.path.isfile(p) and _is_loadable(f):
                size = sum(os.path.getsize(x) for x in split_parts(p) if os.path.isfile(x))
                out.append({"path": p, "name": f[:-5], "size": size, "source": src,
                            "kind": "partial" if missing_message(p) else ggufinfo.kind(p), "arch": ggufinfo.architecture(p) or "",
                            "fit": SPECS.fit(size)})
    return out


LAST_GOOD = os.path.join(DATA_DIR, "last-good-model.txt")
SPECS = specs.Specs(SERVER_EXE, DATA_DIR, MODELS_DIR)

# Hand-picked chat models, each checked on Hugging Face and pinned to one exact file.
RECOMMENDED = [
    {"id": "qwen35-4b", "name": "Qwen3.5 4B", "use": "fast", "file": "Qwen3.5-4B-Q4_K_M.gguf", "size": 2740937888,
     "sha": "00fe7986ff5f6b463e62455821146049db6f9313603938a70800d1fb69ef11a4",
     "url": "https://huggingface.co/unsloth/Qwen3.5-4B-GGUF/resolve/e87f176479d0855a907a41277aca2f8ee7a09523/Qwen3.5-4B-Q4_K_M.gguf",
     "about": "Half the size of BODDA-1 and about twice as fast. Good everyday answers; best pick for weaker PCs and laptops."},
    {"id": "qwen25-coder-7b", "name": "Qwen2.5 Coder 7B", "use": "code", "file": "qwen2.5-coder-7b-instruct-q4_k_m.gguf",
     "size": 4683073536, "sha": "509287f78cb4d4cf6b3843734733b914b2c158e43e22a7f4bf5e963800894d3c",
     "url": "https://huggingface.co/Qwen/Qwen2.5-Coder-7B-Instruct-GGUF/resolve/13fb94bfda8c8cf22497dc57b78f391a9acb426a/qwen2.5-coder-7b-instruct-q4_k_m.gguf",
     "about": "Trained mainly on code. Writes, explains and fixes code well; weaker at general chat."},
]


def last_good():
    try:
        with open(LAST_GOOD, encoding="utf-8") as f:
            p = f.read().strip()
        return p if os.path.isfile(p) and ggufinfo.kind(p) == "chat" else ""
    except OSError:
        return ""


def fallback_model(avoid=""):
    """The model to fall back to: the last one that worked, else BODDA-1, else any chat model."""
    cands = [last_good(), os.path.join(RES_DIR, "BODDA-1.gguf")] + [m["path"] for m in list_local_models() if m["kind"] == "chat"]
    for c in cands:
        if c and os.path.isfile(c) and os.path.abspath(c) != os.path.abspath(avoid or "") and ggufinfo.kind(c) == "chat":
            return c
    return ""


def pick_port(preferred=8080):
    for port in (preferred, 0):
        s = socket.socket()
        try:
            s.bind(("127.0.0.1", port))
            return s.getsockname()[1]
        except OSError:
            pass
        finally:
            s.close()
    return preferred


class JobObject:
    """Windows job object: child processes die automatically if this app dies/crashes."""

    def __init__(self):
        self.handle = None
        try:
            from ctypes import wintypes

            k32 = ctypes.windll.kernel32
            k32.CreateJobObjectW.restype = wintypes.HANDLE
            self.handle = k32.CreateJobObjectW(None, None)

            class BASIC(ctypes.Structure):
                _fields_ = [("PerProcessUserTimeLimit", ctypes.c_int64), ("PerJobUserTimeLimit", ctypes.c_int64),
                            ("LimitFlags", wintypes.DWORD), ("MinimumWorkingSetSize", ctypes.c_size_t),
                            ("MaximumWorkingSetSize", ctypes.c_size_t), ("ActiveProcessLimit", wintypes.DWORD),
                            ("Affinity", ctypes.c_size_t), ("PriorityClass", wintypes.DWORD),
                            ("SchedulingClass", wintypes.DWORD)]

            class IOC(ctypes.Structure):
                _fields_ = [(n, ctypes.c_uint64) for n in
                            ("ReadOp", "WriteOp", "OtherOp", "ReadBytes", "WriteBytes", "OtherBytes")]

            class EXT(ctypes.Structure):
                _fields_ = [("BasicLimitInformation", BASIC), ("IoInfo", IOC),
                            ("ProcessMemoryLimit", ctypes.c_size_t), ("JobMemoryLimit", ctypes.c_size_t),
                            ("PeakProcessMemoryUsed", ctypes.c_size_t), ("PeakJobMemoryUsed", ctypes.c_size_t)]

            info = EXT()
            info.BasicLimitInformation.LimitFlags = 0x2000  # KILL_ON_JOB_CLOSE
            k32.SetInformationJobObject(self.handle, 9, ctypes.byref(info), ctypes.sizeof(info))
        except Exception:
            self.handle = None

    def add(self, proc):
        if self.handle:
            try:
                ctypes.windll.kernel32.AssignProcessToJobObject(self.handle, int(proc._handle))
            except Exception:
                pass


# ---------------------------------------------------------------- llama-server
class ServerManager:
    def __init__(self):
        self.port = pick_port(8080)
        self.proc = None
        self.job = JobObject()
        self.state = "loading"  # loading | ready | error
        self.message = "starting llama-server"
        self.mode = ""
        self.model_path = ""
        self.stop = False
        self.gen = 0  # launch generation: stale threads must not touch state
        self.vision = False
        self.notice = ""
        self.spec = ""  # speculative decoding type for ULTRAMODE, e.g. "ngram-mod"
        self.spec_active = False
        self.lock = threading.Lock()

    def kill(self):
        with self.lock:
            p, self.proc = self.proc, None
        if p and p.poll() is None:
            try:
                subprocess.run(["taskkill", "/F", "/T", "/PID", str(p.pid)], capture_output=True,
                               creationflags=CREATE_NO_WINDOW, timeout=10)
            except Exception:
                try:
                    p.kill()
                except Exception:
                    pass

    def load(self, model_path):
        """(Re)start the engine with a model. Safe to call repeatedly."""
        with self.lock:
            self.gen += 1
            gen = self.gen
        self.kill()
        self.model_path = model_path
        self.state, self.message, self.mode = "loading", "starting llama-server", ""
        threading.Thread(target=self._run, args=(gen, model_path), daemon=True).start()

    def pause(self):
        """Free the graphics card for the image engine. The model reloads on the next chat message."""
        with self.lock:
            self.gen += 1
        self.kill()
        if self.model_path:
            self.state, self.message, self.vision = "paused", "paused to make room for images", False

    def _cur(self, gen):
        return gen == self.gen and not self.stop

    def _launch(self, ngl, model_path, mmproj=None, spec=""):
        self.kill()
        log = open(LOG_FILE, "ab")
        log.write(f"\n=== launch ngl={ngl} model={model_path} ===\n".encode())
        cmd = [SERVER_EXE, "-m", model_path, "--host", "127.0.0.1", "--port", str(self.port),
               "-c", str(tuned_ctx(model_path))] + (["--spec-type", spec] if spec else [])
        # ngl < 0: let the engine split the model between the graphics card and RAM to fit what is free, and keep 1 GB of
        # VRAM spare so Windows does not spill into shared memory (which is what filled up RAM and slowed the whole PC)
        cmd += ["--fit", "on", "--fit-target", "1024"] if ngl < 0 else ["-ngl", str(ngl)]
        if mmproj:
            cmd += ["--mmproj", mmproj]
        p = subprocess.Popen(cmd, cwd=RES_DIR, stdout=log, stderr=log, stdin=subprocess.DEVNULL,
                             creationflags=CREATE_NO_WINDOW)
        self.job.add(p)
        self.proc = p
        return p

    def _run(self, gen, model_path):
        if not os.path.isfile(SERVER_EXE) or not os.path.isfile(model_path):
            if self._cur(gen):
                self.state, self.message = "error", "No model found. Open Models and download or pick one."
            return
        gone = missing_message(model_path)
        if gone:  # the engine would only fail on every retry
            return self._recover(gen, model_path, gone)
        k = ggufinfo.kind(model_path)
        if k != "chat":  # wrong kind of file: no point retrying with less GPU
            name = os.path.basename(model_path)
            why = (f"{name} is an image-generation model, not a chat model." if k == "image"
                   else f"{name} is damaged or not a model file.")
            return self._recover(gen, model_path, why)
        labels = {-1: "GPU", 99: "GPU", 20: "partial GPU", 0: "CPU"}
        mm = model_path[:-5] + ".mmproj.gguf"
        mm = mm if os.path.isfile(mm) else None
        sp = self.spec
        # try the full setup first; if the speed boost is the problem, drop it before dropping GPU layers or vision
        attempts = ([(-1, mm, sp)] if sp else []) + [(n, mm, "") for n in NGL_ATTEMPTS] + ([(-1, None, "")] if mm else [])
        self.vision = False
        self.spec_active = False
        for i, (ngl, mmproj, spec) in enumerate(attempts):
            if not self._cur(gen):
                return
            self.mode = labels[ngl]
            self.message = ("loading model" if i == 0 else
                            f"out of VRAM, retrying: {labels[ngl]}")
            p = self._launch(ngl, model_path, mmproj, spec)
            t0 = time.time()
            while self._cur(gen) and time.time() - t0 < LOAD_TIMEOUT:
                if p.poll() is not None:
                    break
                try:
                    if requests.get(f"http://127.0.0.1:{self.port}/health", timeout=2).status_code == 200:
                        if self._cur(gen):
                            self.mode = self._split_label(self.mode)
                            self.state, self.message = "ready", f"ready ({self.mode})"
                            self.vision = bool(mmproj)
                            self.spec_active = bool(spec)
                            try:
                                with open(LAST_GOOD, "w", encoding="utf-8") as f:
                                    f.write(model_path)
                            except OSError:
                                pass
                            threading.Thread(target=self._watch, args=(gen, p), daemon=True).start()
                        return
                except requests.RequestException:
                    pass
                time.sleep(0.7)
            if not self._cur(gen):
                return
            self.kill()
        if self._cur(gen):
            self._recover(gen, model_path, f"{os.path.basename(model_path)} could not be loaded. It may be too large "
                                           "for this PC or use a format the engine does not support.")

    def _split_label(self, mode):
        """When the engine had to split the model between the card and RAM, say so instead of plain GPU."""
        try:
            with open(LOG_FILE, "rb") as f:
                f.seek(0, 2); f.seek(max(0, f.tell() - 200000))
                tail = f.read().decode("utf-8", "ignore")
            tail = tail[tail.rfind("=== launch"):]
            m = re.findall(r"offloaded (\d+)/(\d+) layers", tail)
            if m and mode == "GPU":
                a, b = int(m[-1][0]), int(m[-1][1])
                if 0 < a < b:
                    return "GPU + RAM"
        except Exception:
            pass
        return mode

    def _recover(self, gen, bad, why):
        """Go back to a model that works instead of leaving the app stuck."""
        good = None if MODEL_LOCK else fallback_model(avoid=bad)
        if MODEL_LOCK and self._cur(gen):
            self.state, self.message = "error", why + " Orlune will not switch models by itself. Open Models and pick one."
            return
        if good and self._cur(gen):
            self.notice = why + f" Switched back to {os.path.basename(good)[:-5]}."
            threading.Thread(target=self.load, args=(good,), daemon=True).start()
            return
        if self._cur(gen):
            self.state, self.message = "error", why + " Open Models and pick another one."

    def _watch(self, gen, p):
        p.wait()
        if self._cur(gen) and self.state == "ready":
            self.state, self.message = "error", "The AI engine stopped unexpectedly. Pick a model to restart it."


server = ServerManager()


def usage_profile():
    """What this account uses Moku for, from its own chats and training. Stays on this PC."""
    try:
        with open(data_file(), encoding="utf-8") as f:
            chats = json.load(f).get("chats", [])
    except Exception:
        chats = []
    replies = [m for c in chats for m in c.get("messages", []) if m.get("role") == "assistant" and not m.get("kind")]
    code = sum(1 for m in replies if "```" in (m.get("content") or ""))
    asks = [m.get("content") or "" for c in chats for m in c.get("messages", []) if m.get("role") == "user" and not m.get("kind")]
    code_words = sum(1 for a in asks if re.search(r"\b(code|function|script|bug|error|python|javascript|lua|c\+\+|html|css|api|class|compile)\b", a, re.I))
    pics = sum(len(m.get("items") or []) for c in chats for m in c.get("messages", []) if m.get("kind") == "image")
    kb_code = sum(1 for s_ in KB.summary() if s_["kind"] in ("folder", "files"))
    n = max(1, len(replies))
    return {"messages": len(replies), "code_share": round((code + code_words) / (2 * n), 2), "pictures": pics,
            "code_sources": kb_code, "coder": (code + code_words) / (2 * n) >= 0.3 or kb_code > 0, "artist": pics >= 3}
images = imagegen.ImageEngine(SD_DIR, IMAGE_MODELS_DIR, server.job, SD_LOG)
FETCHES = {}  # key -> fetcher.Fetch
RUNNER = runnermod.Runner(os.path.join(RES_DIR, "python"),
                          os.path.join(os.environ.get("LOCALAPPDATA", DATA_DIR), APP_NAME, "runs"))
TEXT_EXT = (".txt", ".md", ".py", ".js", ".ts", ".json", ".csv", ".html", ".css", ".lua", ".luau", ".c", ".cpp", ".h", ".cs",
            ".java", ".go", ".rs", ".yaml", ".yml", ".toml", ".ini", ".xml", ".sql", ".sh", ".ps1", ".bat", ".log", ".tsx", ".jsx")


def in_workspace(ws, rel):
    """Resolve rel inside workspace ws (following links); None if it would land outside it."""
    if not ws or not os.path.isdir(ws):
        return None
    root = os.path.normcase(os.path.realpath(ws))
    target = os.path.normcase(os.path.realpath(os.path.join(ws, rel or ".")))
    try:
        return os.path.realpath(os.path.join(ws, rel or ".")) if os.path.commonpath([root, target]) == root else None
    except ValueError:
        return None
WEB_ALLOWED = True
HOTKEYS = None
CLASSIC_FLAG = os.path.join(DATA_DIR, "classic-frame")   # this file present = use the regular Windows title bar
WIN_SAVED = None                                           # the window's size and place from before our own maximize


def _win_hwnd():
    import ctypes
    return ctypes.windll.user32.FindWindowW(None, DISPLAY_NAME)


def _win_rect(hwnd):
    import ctypes
    from ctypes import wintypes
    r = wintypes.RECT()
    ctypes.windll.user32.GetWindowRect(hwnd, ctypes.byref(r))
    return r.left, r.top, r.right - r.left, r.bottom - r.top


def _work_area(hwnd):
    """The part of this window's screen that is not under the taskbar."""
    import ctypes
    from ctypes import wintypes

    class MONITORINFO(ctypes.Structure):
        _fields_ = [("cbSize", wintypes.DWORD), ("rcMonitor", wintypes.RECT), ("rcWork", wintypes.RECT), ("dwFlags", wintypes.DWORD)]
    mi = MONITORINFO(); mi.cbSize = ctypes.sizeof(MONITORINFO)
    ctypes.windll.user32.GetMonitorInfoW(ctypes.windll.user32.MonitorFromWindow(hwnd, 2), ctypes.byref(mi))
    w = mi.rcWork
    return w.left, w.top, w.right - w.left, w.bottom - w.top
VOICE = voice.Voice(os.path.join(os.environ.get("LOCALAPPDATA", DATA_DIR), APP_NAME, "voice"))
MIC = None
MCP = mcp_client.McpManager(os.path.join(DATA_DIR, "mcp.json"), APP_VERSION)
MODEL_LOCK = True  # never swap to another model by itself (the user can allow the fallback in Settings)
UPDATES = updater.Installer(APP_DIR, os.path.join(os.environ.get("LOCALAPPDATA", DATA_DIR), APP_NAME, "update-staging"),
                            APP_VERSION)
JUST_UPDATED = sys.argv[sys.argv.index("--updated") + 1] if "--updated" in sys.argv[:-1] else ""


# ---------------------------------------------------------------- tuning
TUNED_FILE = os.path.join(DATA_DIR, "tuned.json")
TUNE = {"active": False, "step": "", "results": [], "error": "", "done": False, "pick": 0, "model": ""}


def _tuned():
    try:
        with open(TUNED_FILE, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return {}


def tuned_ctx(model_path):
    n = _tuned().get(os.path.basename(model_path or ""))
    return int(n) if isinstance(n, int) and 2048 <= n <= 131072 else 16384


def _tune_run(mp):
    TUNE.update(active=True, step="Freeing the graphics card", results=[], error="", done=False, pick=0, model=os.path.basename(mp))
    prompt = "Summarize the following notes in one short paragraph.\n\n" + ("The quick brown fox jumps over the lazy dog while the model reads a long passage. " * 40)
    try:
        server.pause()
        time.sleep(1.5)
        port = pick_port(8300)
        results = []
        for ctx in (8192, 16384, 32768):
            TUNE["step"] = f"Testing a {ctx // 1024}k context"
            cmd = [SERVER_EXE, "-m", mp, "--host", "127.0.0.1", "--port", str(port), "-c", str(ctx), "--fit", "on", "--fit-target", "1024"]
            p = subprocess.Popen(cmd, cwd=RES_DIR, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, creationflags=CREATE_NO_WINDOW)
            server.job.add(p)
            ok, t0 = False, time.time()
            while time.time() - t0 < 200:
                if p.poll() is not None:
                    break
                try:
                    if requests.get(f"http://127.0.0.1:{port}/health", timeout=2).status_code == 200:
                        ok = True
                        break
                except requests.RequestException:
                    pass
                time.sleep(0.7)
            res = {"ctx": ctx, "ok": ok}
            if ok:
                try:
                    r = requests.post(f"http://127.0.0.1:{port}/v1/chat/completions", timeout=240, json={
                        "messages": [{"role": "user", "content": prompt}], "max_tokens": 96, "stream": False,
                        "chat_template_kwargs": {"enable_thinking": False}})
                    t = r.json().get("timings", {})
                    res.update(read=round(t.get("prompt_per_second", 0), 1), gen=round(t.get("predicted_per_second", 0), 1))
                except Exception:
                    res["ok"] = False
            try:
                subprocess.run(["taskkill", "/F", "/T", "/PID", str(p.pid)], capture_output=True, creationflags=CREATE_NO_WINDOW, timeout=10)
            except Exception:
                pass
            results.append(res)
            TUNE["results"] = list(results)
            time.sleep(1.0)
        good = [r for r in results if r["ok"] and r.get("gen")]
        if not good:
            raise RuntimeError("None of the test sizes could run with this model.")
        best = max(r["gen"] for r in good)
        pick = max((r for r in good if r["gen"] >= 0.85 * best), key=lambda r: r["ctx"])
        d = _tuned()
        d[os.path.basename(mp)] = pick["ctx"]
        with open(TUNED_FILE, "w", encoding="utf-8") as f:
            json.dump(d, f)
        TUNE["pick"] = pick["ctx"]
    except Exception as e:
        TUNE["error"] = str(e)
    finally:
        TUNE.update(active=False, done=True, step="")
        server.load(mp)


# ---------------------------------------------------------------- downloader
class Downloader:
    def __init__(self):
        self.s = {"active": False, "name": "", "done": 0, "total": 0, "error": "", "finished": False}
        self.cancel = False

    def start(self, repo, filename):
        if self.s["active"]:
            return {"ok": False, "error": "A download is already running."}
        if not re.fullmatch(r"[\w.\-]+/[\w.\-]+", repo) or "/" in filename or "\\" in filename or not filename.endswith(".gguf"):
            return {"ok": False, "error": "Invalid model name."}
        self.cancel, self.repo, self.file, self.paused = False, repo, filename, False
        self.s = {"active": True, "name": filename, "done": 0, "total": 0, "error": "", "finished": False}
        threading.Thread(target=self._run, args=(repo, filename), daemon=True).start()
        return {"ok": True}

    def _plan(self, repo, filename):
        """[(file, size)] still to fetch, plus the bytes already here and the full total. Size 0 means not known."""
        parts = split_parts(filename)
        if len(parts) == 1:
            return [(filename, 0)], 0, 0
        r = requests.get(f"{HF}/api/models/{repo}/tree/main", headers=UA, timeout=15)
        r.raise_for_status()
        sizes = {f["path"]: f.get("size", 0) for f in r.json() if f.get("type") == "file"}
        if not all(sizes.get(p) for p in parts):
            raise RuntimeError("Some parts of this model are not on Hugging Face. Pick a different file.")
        todo, have, started = [], 0, 0
        for p in parts:
            dest = os.path.join(MODELS_DIR, p)
            if os.path.isfile(dest) and os.path.getsize(dest) == sizes[p]:
                have += sizes[p]
                continue
            todo.append((p, sizes[p]))
            if os.path.isfile(dest + ".part"):
                started += os.path.getsize(dest + ".part")
        total = sum(sizes[p] for p in parts)
        need, free = total - have - started, shutil.disk_usage(MODELS_DIR).free
        if need > free - 200 * 1024 * 1024:
            raise RuntimeError(f"Not enough disk space. Need {need / 1e9:.1f} GB, free {free / 1e9:.1f} GB.")
        return todo, have, total

    def _run(self, repo, filename):
        try:
            todo, base, total = self._plan(repo, filename)
            count = len(split_parts(filename))
            for name, size in todo:
                if count > 1:
                    self.s["note"] = f"part {split_parts(filename).index(name) + 1} of {count}"
                if not self._one(repo, name, base, total):
                    return  # paused or cancelled
                base += size
            if total:
                self.s.update(done=total, total=total)
            self.s.update(active=False, finished=True, speed=0, eta=0)
        except Exception as e:  # network errors, disk errors...
            self.s.update(active=False, error=str(e) if isinstance(e, RuntimeError) else f"Download failed: {e}")

    def _one(self, repo, filename, base, whole):
        """One file. base = bytes of earlier parts, whole = size of all parts (0 for a single file)."""
        dest = os.path.join(MODELS_DIR, filename)
        part = dest + ".part"
        url = f"{HF}/{repo}/resolve/main/{filename}"
        # first choice: several connections at once (much faster); it says False when the server can't do ranges
        marks = []

        def progress(done, total):
            done, total = base + done, whole or total
            now = time.time()
            marks.append((now, done))
            while len(marks) > 1 and now - marks[0][0] > 4:
                marks.pop(0)
            span = now - marks[0][0]
            speed = (done - marks[0][1]) / span if span > 0.5 else self.s.get("speed", 0)
            self.s.update(total=total, done=done, speed=speed, eta=int((total - done) / speed) if speed > 1 else 0)
        fast = parallel.download(url, part, dict(UA), lambda: self.cancel, progress)
        if fast:
            os.replace(part, dest)
            return True
        if fast is None:  # paused or cancelled; what arrived is kept
            self.s.update(active=False, error="Cancelled.")
            return False
        have = os.path.getsize(part) if os.path.exists(part) else 0
        headers = dict(UA)
        if have:
            headers["Range"] = f"bytes={have}-"
        with requests.get(url, headers=headers, stream=True, timeout=30, allow_redirects=True) as r:
            if r.status_code in (401, 403):
                raise RuntimeError("This model needs a Hugging Face login (gated). Pick a different one.")
            if r.status_code == 404:
                raise RuntimeError("File not found on Hugging Face.")
            if r.status_code == 416:  # already complete
                have = 0
                os.replace(part, dest)
                return True
            r.raise_for_status()
            resumed = r.status_code == 206
            if not resumed:
                have = 0
            total = have + int(r.headers.get("Content-Length", 0))
            free = shutil.disk_usage(MODELS_DIR).free
            if total and total - have > free - 200 * 1024 * 1024:
                raise RuntimeError(f"Not enough disk space. Need {(total - have) / 1e9:.1f} GB, free {free / 1e9:.1f} GB.")
            self.s.update(total=whole or total, done=base + have)
            with open(part, "ab" if resumed else "wb") as f:
                for chunk in r.iter_content(1024 * 256):
                    if self.cancel:
                        self.s.update(active=False, error="Cancelled.")
                        return False
                    f.write(chunk)
                    self.s["done"] += len(chunk)
        os.replace(part, dest)
        return True


downloader = Downloader()


# ---------------------------------------------------------------- JS API
ACCOUNTS = authmod.Accounts(DATA_DIR)
KB = kbmod.KnowledgeBase(ACCOUNTS.current_dir() or DATA_DIR)


def data_file():
    """Chats and settings of whoever is logged in."""
    return os.path.join(ACCOUNTS.current_dir() or DATA_DIR, "chats.json")


def switch_user():
    global KB
    KB = kbmod.KnowledgeBase(ACCOUNTS.current_dir() or DATA_DIR)

WINDOW = None


APPROVE_LOCK = threading.Lock()  # one approval dialog at a time


def native_confirm(title, message):
    """OK / Cancel box from Windows itself: stays in front, and Cancel is the default so Enter cannot approve by accident."""
    import ctypes
    flags = 0x1 | 0x30 | 0x100 | 0x10000 | 0x40000  # OKCANCEL, ICONWARNING, DEFBUTTON2, SETFOREGROUND, TOPMOST
    return ctypes.windll.user32.MessageBoxW(None, message, title, flags) == 1


CPU_SAMPLE = {"t": 0.0, "idle": 0, "all": 0, "pct": None}


def cpu_percent():
    """Processor use since the last sample, as Windows counts it. None until there are two samples."""
    try:
        import ctypes
        if time.time() - CPU_SAMPLE["t"] < 0.8:
            return CPU_SAMPLE["pct"]
        v = [ctypes.c_ulonglong() for _ in range(3)]  # idle, kernel (includes idle), user
        if not ctypes.windll.kernel32.GetSystemTimes(*[ctypes.byref(x) for x in v]):
            return None
        idle, total = v[0].value, v[1].value + v[2].value
        d_all, d_idle = total - CPU_SAMPLE["all"], idle - CPU_SAMPLE["idle"]
        if CPU_SAMPLE["t"] and d_all > 0:
            CPU_SAMPLE["pct"] = round(max(0.0, min(100.0, 100.0 * (d_all - d_idle) / d_all)))
        CPU_SAMPLE.update(t=time.time(), idle=idle, all=total)
        return CPU_SAMPLE["pct"]
    except Exception:
        return None


class Api:
    # --- accounts (local to this PC)
    def auth_state(self):
        return ACCOUNTS.state()

    def auth_signup(self, name, password, remember=True):
        r = ACCOUNTS.signup(name, password, remember)
        if r["ok"]:
            switch_user()
        return r

    def auth_login(self, name, password, remember=True):
        r = ACCOUNTS.login(name, password, remember)
        if r["ok"]:
            switch_user()
        return r

    def auth_logout(self):
        r = ACCOUNTS.logout()
        switch_user()
        return r

    def auth_profile(self):
        return ACCOUNTS.profile()

    def auth_change_password(self, old, new):
        return ACCOUNTS.change_password(old, new)

    def auth_rename(self, new):
        return ACCOUNTS.rename(new)

    def auth_delete(self, password):
        r = ACCOUNTS.delete(password)
        if r["ok"]:
            switch_user()
        return r

    def export_chats(self):
        try:
            src = data_file()
            if not os.path.isfile(src):
                return {"ok": False, "error": "Nothing to export yet."}
            dest = WINDOW.create_file_dialog(webview.SAVE_DIALOG, save_filename="moku-chats.json") if WINDOW else None
            if not dest:
                return {"ok": False}
            dest = dest[0] if isinstance(dest, (list, tuple)) else dest
            shutil.copyfile(src, dest)
            return {"ok": True, "path": dest}
        except Exception as e:
            return {"ok": False, "error": str(e)}

    # --- training / knowledge base
    def kb_list(self):
        return {"sources": KB.summary()}

    def kb_add_files(self):
        picked = WINDOW.create_file_dialog(webview.OPEN_DIALOG, allow_multiple=True) if WINDOW else None
        if not picked:
            return {"ok": False, "error": ""}
        picked = list(picked)
        name = os.path.basename(picked[0]) if len(picked) == 1 else f"{len(picked)} files"
        return KB.add(name, "files", picked)

    def kb_add_folder(self):
        picked = WINDOW.create_file_dialog(webview.FOLDER_DIALOG) if WINDOW else None
        if not picked:
            return {"ok": False, "error": ""}
        folder = picked[0] if isinstance(picked, (list, tuple)) else picked
        return KB.add(os.path.basename(os.path.normpath(folder)) or folder, "folder", [folder])

    def kb_add_text(self, name, text):
        if not (text or "").strip():
            return {"ok": False, "error": "Nothing to add."}
        return KB.add((name or "").strip() or "Pasted text", "text", text=text)

    def kb_remove(self, sid):
        return KB.remove(sid)

    def kb_toggle(self, sid, on):
        return KB.toggle(sid, on)

    def kb_resync(self, sid):
        return KB.resync(sid)

    def kb_search(self, query, k=4):
        try:
            return {"ok": True, "results": KB.search(query or "", k)}
        except Exception as e:
            return {"ok": False, "results": [], "error": str(e)}

    # --- status / data
    def get_status(self):
        vp = self._vision_path()
        return {"state": server.state, "message": server.message, "port": server.port, "mode": server.mode,
                "model": os.path.basename(server.model_path)[:-5] if server.model_path else "",
                "vision": server.vision, "vision_file": bool(vp and os.path.isfile(vp)),
                "turbo": server.spec_active, "version": APP_VERSION, "updated": JUST_UPDATED, "notice": self._take_notice(), "notes": VERSION_NOTES}

    # --- updates (Moku-Update-vX.Y.Z.zip)
    def update_pick(self):
        picked = WINDOW.create_file_dialog(webview.OPEN_DIALOG, file_types=("Orlune update (*.zip)",)) if WINDOW else None
        if not picked:
            return {"ok": False, "error": ""}
        return UPDATES.check(picked[0] if isinstance(picked, (list, tuple)) else picked)

    def update_check(self, path):
        return UPDATES.check(path)

    def update_find_local(self):
        """Look for a newer, checksum-verified Moku-Update zip already on this PC, so updating works with no internet."""
        home = os.path.expanduser("~")
        folders = [os.path.join(home, "Downloads"), os.path.join(home, "Desktop"), os.path.join(os.environ.get("LOCALAPPDATA", DATA_DIR), APP_NAME, "updates")]
        try:  # USB sticks and other removable drives: the top folder and an Orlune folder on it
            mask = ctypes.windll.kernel32.GetLogicalDrives()
            for i in range(26):
                if mask & (1 << i):
                    root = f"{chr(65 + i)}:\\"
                    if ctypes.windll.kernel32.GetDriveTypeW(root) == 2:
                        folders += [root, os.path.join(root, "Orlune"), os.path.join(root, "Orlune Updates")]
        except Exception:
            pass
        os.makedirs(folders[2], exist_ok=True)
        return updater.find_local_update(APP_VERSION, folders)

    def update_repo(self):
        """The GitHub repo (owner/name) updates come from; the user can override it in Settings."""
        return UPDATE_REPO

    def update_remote_check(self, repo=""):
        """Look for a newer release on GitHub. Only runs when the user asks (or turned on the check at start-up)."""
        if not FROZEN and not os.environ.get("MOKU_UPDATE_API"):
            return {"ok": False, "error": "Online updates only work in the installed app."}
        return UPDATES.latest(str(repo or UPDATE_REPO).strip())

    def update_remote_install(self):
        """Download the release found by the last check (checksum verified), then unpack it like a dropped zip."""
        return {"ok": UPDATES.start_remote()}

    def update_install(self, path):
        return {"ok": UPDATES.start(path)}

    def update_progress(self):
        return dict(UPDATES.state)

    def update_apply(self):
        """Hand over to the swap script and close; Moku starts again on the new version."""
        if not FROZEN:
            return {"ok": False, "error": "Updates can only be installed into the packaged app."}
        if not UPDATES.handover():
            return {"ok": False, "error": "The update is not ready."}
        threading.Timer(0.8, lambda: WINDOW.destroy()).start()
        return {"ok": True}

    def _take_notice(self):
        n, server.notice = server.notice, ""
        return n

    def set_turbo(self, on):
        """ULTRAMODE speed-up: needs an engine restart, so only reload when it actually changes."""
        want = TURBO_SPEC if on else ""
        if want != server.spec:
            server.spec = want
            if server.model_path and server.state in ("ready", "error"):
                server.load(server.model_path)
                return {"reloading": True}
        return {"reloading": False}

    def idle_unload(self):
        """The window has been idle: unload the chat model to give the memory back. wake_text() loads it again."""
        if server.state != "ready":
            return {"ok": False}
        server.pause()
        server.message = "resting to free memory"
        return {"ok": True}

    def wake_text(self):
        """Called before a chat message: give the graphics card back to the chat model if images had it."""
        if server.state == "paused":
            images.stop()
            server.load(server.model_path)
        return {"state": server.state}

    # --- vision add-on
    def _vision_path(self):
        if not server.model_path or os.path.basename(server.model_path) != "BODDA-1.gguf":
            return None
        return os.path.join(os.path.dirname(server.model_path), VISION["name"])

    def vision_get(self):
        dest = self._vision_path()
        if not dest:
            return {"ok": False, "error": "Reading images is only set up for BODDA-1. Switch to it in the model menu."}
        if os.path.isfile(dest):
            return {"ok": True, "ready": True}
        if "vision" not in FETCHES or not FETCHES["vision"].state["active"]:
            FETCHES["vision"] = fetcher.Fetch("Image reading for BODDA-1", VISION["url"], dest, VISION["size"], VISION["sha"])
        return {"ok": True, "ready": False}

    def vision_progress(self):
        f = FETCHES.get("vision")
        st = dict(f.state) if f else {"active": False}
        if st.get("finished"):
            FETCHES.pop("vision", None)
            if server.state in ("ready", "error"):
                server.load(server.model_path)  # reload so the chat model picks up the vision file
        return st

    # --- image generation
    def image_models(self):
        return {"models": images.catalog(),
                "downloads": {k[4:]: dict(f.state) for k, f in FETCHES.items() if k.startswith("img:")}}

    def image_model_get(self, mid):
        m = images.model(mid)
        if not m:
            return {"ok": False, "error": "Unknown image model."}
        key = "img:" + mid
        if key not in FETCHES or not FETCHES[key].state["active"]:
            FETCHES[key] = fetcher.Fetch(m["name"], m["url"], os.path.join(IMAGE_MODELS_DIR, m["file"]), m["size"], m["sha"])
        return {"ok": True}

    def image_model_cancel(self, mid):
        f = FETCHES.get("img:" + mid)
        if f:
            f.cancel = True
        return True

    def image_model_delete(self, mid):
        m = images.model(mid)
        if not m:
            return {"ok": False, "error": "Unknown image model."}
        if images.model_id == mid:
            images.stop()
        try:
            os.remove(os.path.join(IMAGE_MODELS_DIR, m["file"]))
            return {"ok": True}
        except OSError as e:
            return {"ok": False, "error": str(e)}

    def _is_real_person(self, prompt):
        """Ask the chat model whether a sexual prompt names a real person. None means it could not answer."""
        if server.state != "ready":
            return None
        try:
            r = requests.post(f"http://127.0.0.1:{server.port}/v1/chat/completions", timeout=30, json={
                "messages": [{"role": "system", "content": "You classify image prompts. Answer with exactly one word: YES or NO."},
                             {"role": "user", "content": "Does this image prompt name or describe a specific real, identifiable "
                                                          "person (a celebrity, public figure, or a private individual by name)? "
                                                          "Fictional characters and generic people are NO.\n\nPrompt: " + prompt}],
                "max_tokens": 5, "temperature": 0, "chat_template_kwargs": {"enable_thinking": False}})
            ans = r.json()["choices"][0]["message"]["content"].strip().upper()
            return True if ans.startswith("YES") else False if ans.startswith("NO") else None
        except Exception:
            return None

    def image_generate(self, opts):
        """opts: model, prompt, negative, width, height, steps, cfg, seed, sampler, init (image id), strength."""
        try:
            prompt = (opts.get("prompt") or "").strip()
            if not prompt:
                return {"ok": False, "error": "Describe the picture you want."}
            refusal = imagegen.safety_check(prompt, opts.get("negative", ""), self._is_real_person)
            if refusal:
                return {"ok": False, "refused": True, "error": refusal}
            m = images.model(opts.get("model"))
            if not m:
                return {"ok": False, "error": "Pick an image model first."}
            init = None
            if opts.get("init"):
                with open(self._image_path(opts["init"]), "rb") as f:
                    init = f.read()
            if server.state in ("ready", "loading") and not opts.get("keep_chat"):
                server.pause()  # both models rarely fit in graphics memory together
            d = m["defaults"]
            cfg = opts.get("cfg")
            r = images.generate(m["id"], prompt, opts.get("negative", ""), opts.get("width") or d["width"],
                                opts.get("height") or d["height"], opts.get("steps") or d["steps"],
                                d["cfg"] if cfg in (None, "") else cfg, opts.get("seed"),
                                opts.get("sampler") or d["sampler"], init, opts.get("strength", 0.5))
            iid = imagegen.new_image_id()
            with open(self._image_path(iid), "wb") as f:
                f.write(r["png"])
            return {"ok": True, "id": iid, "seed": r["seed"], "ms": r["ms"]}
        except Exception as e:
            return {"ok": False, "error": str(e)}

    def image_progress(self):
        return images.progress()

    def _image_path(self, iid):
        if not re.fullmatch(r"[\w\-]+", iid or ""):
            raise ValueError("bad image id")
        d = os.path.join(ACCOUNTS.current_dir() or DATA_DIR, "images")
        os.makedirs(d, exist_ok=True)
        return os.path.join(d, iid + ".png")

    def image_data(self, iid):
        try:
            with open(self._image_path(iid), "rb") as f:
                return "data:image/png;base64," + base64.b64encode(f.read()).decode()
        except Exception:
            return ""

    def image_save_as(self, iid):
        src = self._image_path(iid)
        dest = WINDOW.create_file_dialog(webview.SAVE_DIALOG, save_filename=f"moku-{iid}.png",
                                         file_types=("PNG image (*.png)",)) if WINDOW else None
        if not dest:
            return {"ok": False}
        dest = dest[0] if isinstance(dest, (list, tuple)) else dest
        if not dest.lower().endswith(".png"):
            dest += ".png"
        shutil.copyfile(src, dest)
        return {"ok": True, "path": dest}

    def image_copy(self, iid):
        """Put the image on the Windows clipboard."""
        src = self._image_path(iid)
        ps = ("Add-Type -AssemblyName System.Windows.Forms,System.Drawing;"
              "$i=[System.Drawing.Image]::FromFile($env:MOKU_IMG);[System.Windows.Forms.Clipboard]::SetImage($i);$i.Dispose()")
        r = subprocess.run(["powershell", "-STA", "-NoProfile", "-NonInteractive", "-Command", ps],
                           env=dict(os.environ, MOKU_IMG=src), capture_output=True, creationflags=CREATE_NO_WINDOW, timeout=30)
        return {"ok": r.returncode == 0}

    def image_delete(self, iid):
        try:
            os.remove(self._image_path(iid))
        except (OSError, ValueError):
            pass
        return True

    def image_from_upload(self, data_url):
        """Store a pasted or attached picture as PNG so it can be shown to the model or used as a starting image."""
        tmp = None
        try:
            head, b64 = str(data_url).split(",", 1)
            if len(b64) > 40 * 1024 * 1024 * 4 // 3 + 16:  # about 40 MB once decoded
                return {"ok": False, "error": "That picture is too big (over 40 MB)."}
            raw = base64.b64decode(b64)
            iid = imagegen.new_image_id()
            out = self._image_path(iid)
            if "image/png" in head:
                with open(out, "wb") as f:
                    f.write(raw)
            else:
                tmp = out + ".in"
                with open(tmp, "wb") as f:
                    f.write(raw)
                ps = ("Add-Type -AssemblyName System.Drawing;$i=[System.Drawing.Image]::FromFile($env:MOKU_IN);"
                      "$i.Save($env:MOKU_OUT,[System.Drawing.Imaging.ImageFormat]::Png);$i.Dispose()")
                subprocess.run(["powershell", "-NoProfile", "-NonInteractive", "-Command", ps],
                               env=dict(os.environ, MOKU_IN=tmp, MOKU_OUT=out), capture_output=True,
                               creationflags=CREATE_NO_WINDOW, timeout=30)
            if not os.path.isfile(out):
                return {"ok": False, "error": "That file is not an image Orlune can read."}
            return {"ok": True, "id": iid}
        except subprocess.TimeoutExpired:
            return {"ok": False, "error": "Converting that picture took too long."}
        except Exception as e:
            return {"ok": False, "error": str(e)}
        finally:
            if tmp:
                try:
                    os.remove(tmp)  # the temporary copy goes even when the conversion failed or timed out
                except OSError:
                    pass

    def load_data(self):
        try:
            with open(data_file(), "r", encoding="utf-8") as f:
                return json.load(f)
        except Exception:
            return {"chats": [], "settings": {}}

    def save_data(self, data):
        try:
            tmp = data_file() + ".tmp"
            with open(tmp, "w", encoding="utf-8") as f:
                json.dump(data, f, ensure_ascii=False)
            os.replace(tmp, data_file())
            return True
        except Exception:
            return False

    # --- approvals: a Windows dialog raised here, so a script in the page cannot answer it
    def _approve(self, title, intro, exact):
        if not WINDOW:
            return False
        if len(exact) > 1800:
            exact = f"{exact[:1200]}\n\n... [{len(exact) - 1700} characters not shown] ...\n\n{exact[-500:]}"
        try:
            with APPROVE_LOCK:
                return native_confirm(title, f"{intro}\n\n{exact}")
        except Exception:
            return False

    # --- running code (chat Run buttons and agents)
    def code_run(self, code, full=False, rid=None, timeout=30, read_dir=None):
        """full=True always asks in a Windows dialog first, showing the code.
        read_dir: an agent's workspace, which the code may read (never write)."""
        if full and not self._approve("Run with full access?", "This Python code can read and change anything your account can:", str(code or "")):
            return {"ok": False, "output": "Not run: full access was not allowed.", "exit": -1, "ms": 0}
        try:
            return RUNNER.run(code or "", full=bool(full), timeout=max(5, min(int(timeout or 30), 120)), rid=rid,
                              read_dirs=[read_dir] if read_dir else [])
        except Exception as e:
            return {"ok": False, "output": f"Could not start Python: {e}", "exit": -1, "ms": 0}

    def code_stop(self, rid=None):
        return RUNNER.stop(rid)

    def code_folder(self, folder):
        if folder and os.path.isdir(folder) and os.path.commonpath([os.path.realpath(folder), os.path.realpath(RUNNER.runs)]) == os.path.realpath(RUNNER.runs):
            os.startfile(folder)
        return True

    def save_blob(self, name, b64):
        """Save base64 data the page made (a diagram or graph) to a file the user picks."""
        try:
            dest = WINDOW.create_file_dialog(webview.SAVE_DIALOG, save_filename=os.path.basename(name or "moku.png")) if WINDOW else None
            if not dest:
                return {"ok": False}
            dest = dest[0] if isinstance(dest, (list, tuple)) else dest
            with open(dest, "wb") as f:
                f.write(base64.b64decode(b64))
            return {"ok": True, "path": dest}
        except Exception as e:
            return {"ok": False, "error": str(e)}

    def set_model_lock(self, on):
        """True: Moku never changes the chat model on its own, even if the chosen one fails to load."""
        global MODEL_LOCK
        MODEL_LOCK = bool(on)
        return MODEL_LOCK

    # --- web tools (agents only; the user can switch them off in Settings)
    def set_web(self, on):
        global WEB_ALLOWED
        WEB_ALLOWED = bool(on)
        return WEB_ALLOWED

    def web_search(self, query, n=5):
        if not WEB_ALLOWED:
            return {"ok": False, "text": "Web access is switched off in Orlune's settings."}
        return {"ok": True, "text": webtools.search(query, n)}

    def web_fetch(self, url):
        if not WEB_ALLOWED:
            return {"ok": False, "text": "Web access is switched off in Orlune's settings."}
        return {"ok": True, "text": webtools.fetch(url)}

    def web_research(self, query, pages=3):
        """Search and read the top pages in one go; returns the text plus numbered sources for citing."""
        if not WEB_ALLOWED:
            return {"ok": False, "text": "Web access is switched off in Orlune's settings.", "sources": []}
        return webtools.research(query, max(1, min(int(pages or 3), 5)))

    # --- agent workspace (a folder the user picked; writes only after the user approves each one)
    def ws_pick(self):
        picked = WINDOW.create_file_dialog(webview.FOLDER_DIALOG) if WINDOW else None
        if not picked:
            return ""
        return picked[0] if isinstance(picked, (list, tuple)) else picked

    def ws_list(self, ws, rel="."):
        p = in_workspace(ws, rel)
        if not p or not os.path.isdir(p):
            return {"ok": False, "error": f"'{rel}' is not a folder inside the workspace."}
        out = []
        for i, name in enumerate(sorted(os.listdir(p))):
            if i >= 200:
                out.append("... (more not shown)")
                break
            full = os.path.join(p, name)
            out.append(name + "/" if os.path.isdir(full) else f"{name} ({os.path.getsize(full)} bytes)")
        return {"ok": True, "items": out}

    def ws_pick_file(self):
        """Pick one file to work on: the agent's workspace becomes its folder and the chat is told which file."""
        picked = WINDOW.create_file_dialog(webview.OPEN_DIALOG) if WINDOW else None
        if not picked:
            return {"ok": False}
        path = picked[0] if isinstance(picked, (list, tuple)) else picked
        return {"ok": True, "path": path, "dir": os.path.dirname(path), "name": os.path.basename(path)}

    def ws_read(self, ws, rel, limit=6000, offset=0):
        """Read part of a file in the workspace, of any size: text files by byte position (negative offset = from the
        end), PDF / Word / Excel / PowerPoint by characters of their extracted text."""
        p = in_workspace(ws, rel)
        if not p or not os.path.isfile(p):
            return {"ok": False, "error": f"'{rel}' is not a file inside the workspace."}
        limit = max(200, min(int(limit or 6000), 40000))
        try:
            if docread.kind_of(p) == "text" and os.path.splitext(p)[1].lower() not in (".html", ".htm", ".rtf"):
                r = docread.read_window(p, int(offset or 0), limit)
                if not r["ok"]:
                    return r
                return {"ok": True, "text": r["text"] + "\n" + r["note"], "size": r["size"]}
            r = docread.extract(p)
            if not r["ok"]:
                return {"ok": False, "error": r["error"]}
            text, off = r["text"], max(0, int(offset or 0))
            chunk = text[off:off + limit]
            end = off + len(chunk)
            note = f"[characters {off:,} to {end:,} of {len(text):,}]" + (f" [more: call read_file again with offset={end}]" if end < len(text) else "")
            return {"ok": True, "text": chunk + "\n" + note, "size": os.path.getsize(p)}
        except OSError as e:
            return {"ok": False, "error": f"Could not read that file ({e.strerror or type(e).__name__})."}

    def ws_search(self, ws, query, rel=".", start=0):
        p = in_workspace(ws, rel or ".")
        if not p:
            return {"ok": False, "error": f"'{rel}' is not inside the workspace."}
        try:
            return {"ok": True, "text": docread.search(p, query, start=max(0, int(start or 0)))}
        except OSError as e:
            return {"ok": False, "error": f"Could not search ({e.strerror or type(e).__name__})."}

    def ws_overview(self, ws, rel="."):
        p = in_workspace(ws, rel or ".")
        if not p or not os.path.isdir(p):
            return {"ok": False, "error": f"'{rel}' is not a folder inside the workspace."}
        return {"ok": True, "text": docread.overview(p)}

    def ws_info(self, ws, rel):
        p = in_workspace(ws, rel)
        if not p or not os.path.isfile(p):
            return {"ok": False, "error": f"'{rel}' is not a file inside the workspace."}
        try:
            return {"ok": True, "text": docread.file_info(p)}
        except OSError as e:
            return {"ok": False, "error": f"Could not open that file ({e.strerror or type(e).__name__})."}

    def ws_read_full(self, ws, rel):
        """The whole text of a file (up to 1 MB), for precise edits. The page shows any change for approval first."""
        p = in_workspace(ws, rel)
        if not p or not os.path.isfile(p):
            return {"ok": False, "error": f"'{rel}' is not a file inside the workspace."}
        if os.path.getsize(p) > 1_000_000:
            return {"ok": False, "error": "That file is too large to edit in one go (over 1 MB)."}
        with open(p, "rb") as f:
            raw = f.read()
        if b"\0" in raw[:4000]:
            return {"ok": False, "error": "That is a binary file, not text."}
        return {"ok": True, "text": raw.decode("utf-8", errors="replace")}

    def run_command(self, ws, command, timeout=120):
        """Run one shell command in the workspace folder. Always asks in a Windows dialog first, showing this exact command.
        Output is capped; the whole process tree is killed at the time limit."""
        cwd = in_workspace(ws, ".")
        if not cwd or not os.path.isdir(cwd):
            return {"ok": False, "output": "No workspace folder is set, so commands are off.", "code": -1}
        command = str(command or "").strip()
        if not command:
            return {"ok": False, "output": "Empty command.", "code": -1}
        if len(command) > 1800:
            return {"ok": False, "output": "That command is too long to show for approval, so it was not run.", "code": -1}
        if not self._approve("Run this command?", f"In {cwd}:", command):
            return {"ok": False, "output": "Not run: the command was not allowed.", "code": -1}
        t0 = time.time()
        try:
            p = subprocess.Popen(command, shell=True, cwd=cwd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                                 stdin=subprocess.DEVNULL, creationflags=0x08000000)
            try:
                out, _ = p.communicate(timeout=max(5, min(int(timeout or 120), 600)))
                timed_out = False
            except subprocess.TimeoutExpired:
                subprocess.run(["taskkill", "/F", "/T", "/PID", str(p.pid)], capture_output=True, creationflags=0x08000000)
                out, _ = p.communicate()
                timed_out = True
        except OSError as e:
            return {"ok": False, "output": f"Could not run it: {e}", "code": -1}
        text = (out or b"").decode("utf-8", errors="replace")
        if len(text) > 20000:
            text = text[:8000] + f"\n... [{len(text) - 16000} characters cut] ...\n" + text[-8000:]
        return {"ok": p.returncode == 0 and not timed_out, "output": text, "code": p.returncode, "timed_out": timed_out,
                "seconds": round(time.time() - t0, 1)}

    def ws_write(self, ws, rel, content):
        """Only called by the page after the user clicked Allow on this exact write."""
        p = in_workspace(ws, rel)
        if not p or os.path.isdir(p):
            return {"ok": False, "error": f"'{rel}' is not a file path inside the workspace."}
        os.makedirs(os.path.dirname(p), exist_ok=True)
        existed = os.path.isfile(p)
        with open(p, "w", encoding="utf-8", newline="") as f:
            f.write(content or "")
        return {"ok": True, "path": os.path.relpath(p, ws), "created": not existed, "size": len((content or "").encode())}

    # --- this PC + recommendations
    def pc_specs(self, rescan=False):
        if rescan or not SPECS.info:
            SPECS.scan()
        return SPECS.info

    def recommendations(self):
        prof, out = usage_profile(), []
        have = {m["name"].lower() + ".gguf" for m in list_local_models()}
        for r in RECOMMENDED:
            why = []
            if r["use"] == "code" and prof["coder"]:
                why.append("You use Orlune a lot for code")
            if r["use"] == "fast" and SPECS.fit(r["size"])[0] == "great" and SPECS.fit(5627044704)[0] != "great":
                why.append("BODDA-1 is heavy for this PC; this one runs smoothly")
            if r["use"] == "fast" and not why:
                why.append("Quicker replies when you don't need the big model")
            f = FETCHES.get("rec:" + r["id"])
            out.append({k: r[k] for k in ("id", "name", "use", "size", "about")} |
                       {"fit": SPECS.fit(r["size"]), "why": why, "for_you": bool(why) and (r["use"] != "fast" or "heavy" in why[0]),
                        "installed": r["file"].lower() in have, "download": dict(f.state) if f else None})
        out.sort(key=lambda x: (not x["for_you"], x["installed"]))
        return {"profile": prof, "models": out}

    def rec_get(self, rid):
        r = next((x for x in RECOMMENDED if x["id"] == rid), None)
        if not r:
            return {"ok": False, "error": "Unknown model."}
        key = "rec:" + rid
        if key not in FETCHES or not FETCHES[key].state["active"]:
            FETCHES[key] = fetcher.Fetch(r["name"], r["url"], os.path.join(MODELS_DIR, r["file"]), r["size"], r["sha"])
        return {"ok": True}

    def rec_cancel(self, rid):
        f = FETCHES.get("rec:" + rid)
        if f:
            f.cancel = True
        return True

    # --- local models
    def list_models(self):
        return {"models": list_local_models(), "active": server.model_path}

    # --- storage page: how much space Orlune uses, by kind
    def storage_info(self):
        def size(path):
            total = 0
            for root, _dirs, files in os.walk(path):
                for fn in files:
                    try:
                        total += os.path.getsize(os.path.join(root, fn))
                    except OSError:
                        pass
            return total
        base = os.path.join(os.environ.get("LOCALAPPDATA", DATA_DIR), APP_NAME)
        folders = [("models", "Chat models", MODELS_DIR), ("images", "Image models", IMAGE_MODELS_DIR),
                   ("voice", "Voice", os.path.join(base, "voice")), ("data", "Chats and settings", DATA_DIR)]
        out, seen = [], set()
        for key, label, path in folders:
            real = os.path.realpath(path)
            n = size(path) if os.path.isdir(path) and real not in seen else 0
            seen.add(real)
            out.append({"key": key, "label": label, "path": path, "bytes": n})
        rb = os.path.realpath(base)
        under = sum(f["bytes"] for f in out if os.path.realpath(f["path"]).startswith(rb))
        other = max(0, size(base) - under) if os.path.isdir(base) else 0
        known = sum(f["bytes"] for f in out)
        free = 0
        try:
            import shutil
            free = shutil.disk_usage(MODELS_DIR if os.path.isdir(MODELS_DIR) else base).free
        except Exception:
            pass
        return {"ok": True, "folders": out, "other": other, "total": known + other, "free": free,
                "models": [{"name": m["name"], "size": m.get("size", 0), "path": m["path"], "source": m.get("source", "")}
                           for m in list_local_models()]}

    def open_storage_folder(self, key):
        paths = {"models": MODELS_DIR, "images": IMAGE_MODELS_DIR,
                 "voice": os.path.join(os.environ.get("LOCALAPPDATA", DATA_DIR), APP_NAME, "voice"), "data": DATA_DIR}
        p = paths.get(key)
        if p:
            os.makedirs(p, exist_ok=True)
            os.startfile(p)
        return bool(p)

    # --- agent undo, git and tests helpers (called only when the user clicks the matching button)
    def ws_delete(self, ws, rel):
        """Undo of a file the agent created: removes that one file inside the workspace."""
        p = in_workspace(ws, rel)
        if not p or not os.path.isfile(p):
            return {"ok": False, "error": f"'{rel}' is not a file inside the workspace."}
        try:
            os.remove(p)
            return {"ok": True}
        except OSError as e:
            return {"ok": False, "error": str(e)}

    def _git(self, cwd, *args, timeout=30):
        r = subprocess.run(["git", *args], cwd=cwd, capture_output=True, timeout=timeout, creationflags=CREATE_NO_WINDOW)
        return r.returncode, r.stdout.decode("utf-8", "replace"), r.stderr.decode("utf-8", "replace")

    def git_info(self, ws):
        cwd = in_workspace(ws, ".")
        if not cwd or not os.path.isdir(cwd):
            return {"ok": False, "repo": False, "error": "No project folder is set."}
        try:
            code, out, err = self._git(cwd, "status", "--porcelain=v1", "-b", "-uall")
        except FileNotFoundError:
            return {"ok": False, "repo": False, "error": "Git is not installed on this PC."}
        except Exception as e:
            return {"ok": False, "repo": False, "error": str(e)}
        if code != 0:
            return {"ok": False, "repo": False, "error": "This folder is not a git project."}
        lines = out.splitlines()
        branch = lines[0][3:].split("...")[0] if lines and lines[0].startswith("##") else ""
        files = [{"s": (ln[:2].strip() or "?"), "path": ln[3:].strip().strip('"')} for ln in lines[1:201]]
        try:
            stat = self._git(cwd, "diff", "--shortstat", "HEAD")[1].strip()
        except Exception:
            stat = ""
        try:  # per-file added / removed line counts for the Review changes card
            ns = {}
            for ln in self._git(cwd, "diff", "--numstat", "HEAD")[1].splitlines():
                p = ln.split("\t")
                if len(p) == 3:
                    ns[p[2].strip().strip('"')] = [int(p[0]) if p[0].isdigit() else 0, int(p[1]) if p[1].isdigit() else 0]
            for f in files:
                f["a"], f["d"] = ns.get(f["path"], [0, 0])
        except Exception:
            pass
        return {"ok": True, "repo": True, "branch": branch, "files": files, "stat": stat, "more": max(0, len(lines) - 201)}

    def git_diff(self, ws, rel=""):
        cwd = in_workspace(ws, ".")
        if not cwd:
            return {"ok": False, "error": "No project folder is set."}
        args = ["diff", "HEAD", "--"] + ([rel] if rel else [])
        try:
            code, out, err = self._git(cwd, *args, timeout=40)
        except Exception as e:
            return {"ok": False, "error": str(e)}
        return {"ok": code == 0, "text": out[:30000], "error": err[-300:] if code else ""}

    def git_commit(self, ws, message):
        cwd = in_workspace(ws, ".")
        message = str(message or "").strip()
        if not cwd or not message:
            return {"ok": False, "error": "A commit needs a folder and a message."}
        try:
            self._git(cwd, "add", "-A")
            code, out, err = self._git(cwd, "commit", "-m", message, timeout=60)
        except Exception as e:
            return {"ok": False, "error": str(e)}
        return {"ok": code == 0, "text": (out + err).strip()[-600:]}

    # --- tune for this PC: try a few context sizes with the loaded model and keep the one that stays fast
    def tune_start(self):
        mp = server.model_path
        if TUNE["active"]:
            return {"ok": False, "error": "A speed test is already running."}
        if not mp or not os.path.isfile(mp):
            return {"ok": False, "error": "Load a model first."}
        threading.Thread(target=_tune_run, args=(mp,), daemon=True).start()
        return {"ok": True}

    def tune_status(self):
        return dict(TUNE, tuned=_tuned().get(os.path.basename(server.model_path or ""), None))

    # --- screen, OCR, MCP tool servers
    def screen_capture(self, hide=True):
        """A PNG of the monitor the mouse is on, as base64. Orlune hides itself for a moment so it is not in the picture."""
        try:
            if hide and WINDOW:
                WINDOW.minimize(); time.sleep(0.45)
            png, w, h = screen.capture_png()
            return {"ok": True, "png": base64.b64encode(png).decode(), "w": w, "h": h}
        except Exception as e:
            return {"ok": False, "error": f"Could not capture the screen: {e}"}
        finally:
            if hide and WINDOW:
                try:
                    WINDOW.restore()
                except Exception:
                    pass

    def ocr_image_data(self, b64):
        """Read the text in a picture the page holds (pasted or attached)."""
        import tempfile
        path = os.path.join(tempfile.gettempdir(), "orlune_ocr_input.png")
        if len(str(b64)) > 40 * 1024 * 1024 * 4 // 3 + 64:
            return {"ok": False, "error": "That picture is too big to read (over 40 MB)."}
        try:
            with open(path, "wb") as f:
                f.write(base64.b64decode(b64.split(",")[-1]))
            return {"ok": True, "text": ocr.ocr_image(path)}
        except Exception as e:
            return {"ok": False, "error": str(e)}
        finally:
            try:
                os.remove(path)
            except OSError:
                pass

    def hotkeys_status(self):
        return HOTKEYS.ok if HOTKEYS else {}

    def mcp_list(self):
        return MCP.listing()

    def mcp_add(self, name, command, trust=False):
        if not self._approve("Add this tool server?", "Orlune will run this program now and each time it starts" + (", and use its tools without asking:" if trust else ":"), f"{name}\n{command}"):
            return {"ok": False, "denied": True, "error": "Not added: it was not allowed."}
        return MCP.add(name, command, trust)

    def mcp_remove(self, name):
        return MCP.remove(name)

    def mcp_restart(self, name):
        ok = MCP.start(name)
        srv = MCP.servers.get(name)
        return {"ok": ok, "error": "" if ok else (srv.error if srv else "")}

    def mcp_trust(self, name, trust):
        return MCP.set_trust(name, trust)

    def mcp_call(self, server, tool, args):
        return MCP.call(server, tool, args if isinstance(args, dict) else {})

    # --- voice: talk to Orlune (whisper.cpp) and natural voice replies (Piper), both optional downloads
    def voice_status(self):
        inst = {}
        for kind in ("listen", "speak"):
            fs = [FETCHES[k] for k in FETCHES if k.startswith("voice:" + kind + ":")]
            if fs:
                inst[kind] = {"done": sum(f.state.get("done", 0) for f in fs), "total": sum(f.state.get("total", 0) for f in fs),
                              "active": any(f.state.get("active") for f in fs),
                              "error": next((f.state["error"] for f in fs if f.state.get("error")), "")}
        return {"listen": VOICE.ready("listen"), "speak": VOICE.ready("speak"), "installing": inst,
                "recording": bool(MIC and MIC.active), "level": MIC.level if MIC and MIC.active else 0,
                "sizes": {k: sum(x["size"] for x in voice.PARTS[k]) for k in voice.PARTS}}

    def voice_install(self, kind):
        """Download the parts for listen or speak (pinned and SHA-256 checked), then unpack them."""
        if kind not in voice.PARTS:
            return {"ok": False, "error": "Unknown voice part."}
        if VOICE.ready(kind):
            return {"ok": True}
        keys = []
        for part in voice.PARTS[kind]:
            key = "voice:" + kind + ":" + part["file"]
            have = (part.get("unzip") and (VOICE.whisper_exe() if part["unzip"] == "whisper" else VOICE.piper_exe())) \
                or (not part.get("unzip") and os.path.isfile(VOICE._path(part["file"])))
            if have:
                continue
            if key not in FETCHES or not FETCHES[key].state["active"]:
                FETCHES[key] = fetcher.Fetch(part["name"], part["url"], VOICE._path(part["file"]), part["size"], part["sha"])
            keys.append(key)

        def finish():
            while any(FETCHES.get(k) and FETCHES[k].state.get("active") for k in keys):
                time.sleep(0.5)
            if all(FETCHES.get(k) and FETCHES[k].state.get("finished") for k in keys):
                try:
                    VOICE.finish_install(kind)
                except Exception:
                    pass
        threading.Thread(target=finish, daemon=True).start()
        return {"ok": True}

    def voice_record_start(self, device=""):
        global MIC
        if not VOICE.ready("listen"):
            return {"ok": False, "error": "Voice input is not installed yet."}
        VOICE.stop_speaking()
        MIC = MIC or voice.Recorder()
        ok = MIC.start(voice.device_id(device) if device else voice.pick_default())
        return {"ok": ok, "error": MIC.error}

    def voice_inputs(self):
        try:
            return {"ok": True, "devices": voice.list_inputs()}
        except Exception as e:
            return {"ok": False, "devices": [], "error": str(e)}

    def voice_mic_test(self):
        """Speak for a few seconds: every microphone listens at once, and the loudest one is the one you are using."""
        global MIC
        if MIC and MIC.active:
            return {"ok": False, "error": "Stop recording first."}
        try:
            return {"ok": True, "results": voice.mic_test()}
        except Exception as e:
            return {"ok": False, "error": str(e)}

    def voice_record_stop(self, transcribe=True):
        if not MIC or not MIC.active:
            return {"ok": False, "error": "Not recording."}
        path, secs = MIC.stop()
        if not transcribe:
            return {"ok": True, "text": ""}
        if secs < 0.4:
            return {"ok": False, "error": "That was too short. Hold the mic and speak."}
        try:
            return {"ok": True, "text": VOICE.listen(path), "seconds": round(secs, 1)}
        except Exception as e:
            return {"ok": False, "error": str(e)}

    def voice_speak(self, text):
        try:
            return {"ok": True, "seconds": VOICE.speak(str(text)[:4000])}
        except Exception as e:
            return {"ok": False, "error": str(e)}

    def voice_stop(self):
        VOICE.stop_speaking()
        return True

    # --- the window frame: with no Windows title bar the header carries the window buttons
    def window_style(self):
        return {"classic": os.path.isfile(CLASSIC_FLAG)}

    def window_set_classic(self, classic):
        """Choose the regular Windows title bar instead of the integrated header. Takes effect the next time Orlune starts."""
        try:
            if classic:
                os.makedirs(DATA_DIR, exist_ok=True)
                open(CLASSIC_FLAG, "w").close()
            elif os.path.isfile(CLASSIC_FLAG):
                os.remove(CLASSIC_FLAG)
            return True
        except OSError:
            return False

    def win_minimize(self):
        if WINDOW:
            WINDOW.minimize()
        return True

    def win_close(self):
        if WINDOW:
            WINDOW.destroy()
        return True

    def win_rect(self):
        h = _win_hwnd()
        if not h:
            return None
        x, y, w, hh = _win_rect(h)
        return {"x": x, "y": y, "w": w, "h": hh, "max": WIN_SAVED is not None}

    def win_set_rect(self, x, y, w, h):
        """Move and resize in one step (used when dragging an edge or corner)."""
        import ctypes
        hw = _win_hwnd()
        if hw:
            ctypes.windll.user32.SetWindowPos(hw, 0, int(x), int(y), int(w), int(h), 0x0004 | 0x0010)  # no z-order change, no activation
        return True

    def win_toggle_max(self):
        """Fill the screen's usable area (not covering the taskbar) and back. Returns True when maximized."""
        import ctypes
        global WIN_SAVED
        hw = _win_hwnd()
        if not hw:
            return False
        flags = 0x0004 | 0x0010
        if WIN_SAVED is None:
            WIN_SAVED = _win_rect(hw)
            x, y, w, h = _work_area(hw)
        else:
            x, y, w, h = WIN_SAVED
            WIN_SAVED = None
        ctypes.windll.user32.SetWindowPos(hw, 0, x, y, w, h, flags)
        return WIN_SAVED is not None

    def switch_model(self, path):
        ms = {m["path"]: m for m in list_local_models()}
        if path not in ms:
            return {"ok": False, "error": "Model not found."}
        if ms[path]["kind"] == "image":
            return {"ok": False, "error": "That is an image-generation model, not a chat model. Use Image mode and the Image models tab."}
        if ms[path]["kind"] == "broken":
            return {"ok": False, "error": "That file is damaged or not a model. Delete it and download it again."}
        if ms[path]["kind"] == "partial":
            return {"ok": False, "error": missing_message(path)}
        server.load(path)
        return {"ok": True}

    def delete_model(self, path):
        if os.path.dirname(os.path.abspath(path)) != os.path.abspath(MODELS_DIR):
            return {"ok": False, "error": "Only downloaded models can be deleted."}
        if os.path.abspath(path) == os.path.abspath(server.model_path):
            return {"ok": False, "error": "Switch to another model first."}
        try:
            for p in split_parts(path):
                for x in (p, p + ".part", p + ".part.json"):
                    if os.path.isfile(x):
                        os.remove(x)
            return {"ok": True}
        except OSError as e:
            return {"ok": False, "error": str(e)}

    # --- Hugging Face
    def search_models(self, query):
        try:
            r = requests.get(f"{HF}/api/models", headers=UA, timeout=15, params={
                "search": query or "gguf", "filter": "gguf", "sort": "downloads", "direction": -1, "limit": 30,
                "expand[]": ["gguf", "pipeline_tag", "downloads", "likes", "gated"]})
            r.raise_for_status()
            out = []
            for m in r.json():
                arch = ((m.get("gguf") or {}).get("architecture") or "").lower()
                tag = m.get("pipeline_tag") or ""
                if tag in ("text-to-image", "image-to-image", "text-to-video", "image-to-video", "text-to-speech",
                           "automatic-speech-recognition", "text-to-audio") or ggufinfo.IMAGE_ARCH.search(arch or "-"):
                    continue  # not a chat model: the chat engine cannot run it
                out.append({"id": m["id"], "downloads": m.get("downloads", 0), "likes": m.get("likes", 0),
                            "total": (m.get("gguf") or {}).get("total", 0), "gated": bool(m.get("gated")),
                            "vision": tag == "image-text-to-text",
                            "fit": SPECS.fit((m.get("gguf") or {}).get("total", 0) * 0.6)})
            return {"ok": True, "results": out[:20]}
        except Exception:
            return {"ok": False, "error": "Can't reach Hugging Face. Check your internet connection."}

    def repo_files(self, repo):
        try:
            r = requests.get(f"{HF}/api/models/{repo}/tree/main", headers=UA, timeout=15)
            r.raise_for_status()
            sizes = {f["path"]: f.get("size", 0) for f in r.json() if f.get("type") == "file"}
            out = []
            for name in sizes:
                parts = split_parts(name)
                if _is_loadable(name) and all(p in sizes for p in parts):
                    size = sum(sizes[p] for p in parts)  # a split model is one download of all its parts
                    out.append({"name": name, "size": size, "fit": SPECS.fit(size), "parts": len(parts)})
            return {"ok": True, "files": out}
        except Exception:
            return {"ok": False, "error": "Couldn't list files for this model."}

    def start_download(self, repo, filename):
        return downloader.start(repo, filename)

    def download_progress(self):
        return dict(downloader.s)

    def cancel_download(self):
        downloader.cancel = True
        return True

    # --- what is happening: graphics memory, and every download in one list with pause and resume
    def gpu_status(self):
        used = GPU.used()
        total = (SPECS.info or {}).get("vram") or 0
        return {"ok": used is not None, "used": used or 0, "total": total}

    def perf_status(self):
        """For the live performance panel: system memory, and how much of it the model engine holds."""
        out = {"ok": True, "ram_total": 0, "ram_used": 0, "engine_ram": 0, "cpu": cpu_percent(), "disk_total": 0, "disk_used": 0}
        try:  # the drive the models live on
            import shutil
            du = shutil.disk_usage(MODELS_DIR if os.path.isdir(MODELS_DIR) else DATA_DIR)
            out.update(disk_total=du.total, disk_used=du.total - du.free)
        except Exception:
            pass
        try:
            total, avail = specs._ram()
            out.update(ram_total=total, ram_used=total - avail)
        except Exception:
            out["ok"] = False
        try:
            p = server.proc
            if p and p.poll() is None:
                import ctypes
                from ctypes import wintypes

                class PMC(ctypes.Structure):
                    _fields_ = [("cb", wintypes.DWORD), ("PageFaultCount", wintypes.DWORD), ("PeakWorkingSetSize", ctypes.c_size_t),
                                ("WorkingSetSize", ctypes.c_size_t), ("QuotaPeakPagedPoolUsage", ctypes.c_size_t),
                                ("QuotaPagedPoolUsage", ctypes.c_size_t), ("QuotaPeakNonPagedPoolUsage", ctypes.c_size_t),
                                ("QuotaNonPagedPoolUsage", ctypes.c_size_t), ("PagefileUsage", ctypes.c_size_t),
                                ("PeakPagefileUsage", ctypes.c_size_t)]
                k32 = ctypes.windll.kernel32
                k32.OpenProcess.restype = wintypes.HANDLE
                h = k32.OpenProcess(0x1010, False, p.pid)
                if h:
                    m = PMC(); m.cb = ctypes.sizeof(PMC)
                    if ctypes.windll.psapi.GetProcessMemoryInfo(h, ctypes.byref(m), m.cb):
                        out["engine_ram"] = int(m.WorkingSetSize)
                    k32.CloseHandle(h)
        except Exception:
            pass
        return out

    def downloads_list(self):
        out = []
        s = downloader.s
        if s.get("name"):
            label = s["name"][:-5] if s["name"].endswith(".gguf") else s["name"]
            label = SPLIT.sub("", s["name"]) + f" ({s['note']})" if s.get("note") else label
            out.append({"id": "hf", "label": label, "done": s.get("done", 0),
                        "total": s.get("total", 0), "speed": s.get("speed", 0), "active": bool(s.get("active")),
                        "finished": bool(s.get("finished")), "paused": bool(getattr(downloader, "paused", False)) and not s.get("active"),
                        "error": "" if getattr(downloader, "paused", False) else s.get("error", "")})
        for key, f in FETCHES.items():
            st = f.state
            out.append({"id": key, "label": st.get("label", key), "done": st.get("done", 0), "total": st.get("total", 0), "speed": st.get("speed", 0),
                        "active": bool(st.get("active")), "finished": bool(st.get("finished")),
                        "paused": bool(getattr(f, "paused", False)) and not st.get("active"),
                        "error": "" if getattr(f, "paused", False) else st.get("error", "")})
        return out

    def download_pause(self, did):
        """Stop a download but keep what arrived; resuming carries on from there."""
        if did == "hf":
            if downloader.s.get("active"):
                downloader.paused, downloader.cancel = True, True
            return True
        f = FETCHES.get(did)
        if f and f.state.get("active"):
            f.paused, f.cancel = True, True
        return True

    def download_resume(self, did):
        if did == "hf":
            if not getattr(downloader, "repo", None):
                return {"ok": False, "error": "Start this download again from Models."}
            downloader.paused = False
            return downloader.start(downloader.repo, downloader.file)
        f = FETCHES.get(did)
        if not f:
            return {"ok": False, "error": "That download is gone."}
        if f.state.get("active"):
            return {"ok": True}
        FETCHES[did] = fetcher.Fetch(f.label, f.url, f.dest, f.size, f.sha)
        return {"ok": True}

    def download_forget(self, did):
        """Remove a finished, failed or paused download from the list."""
        if did == "hf":
            if not downloader.s.get("active"):
                downloader.s = {"active": False, "name": "", "done": 0, "total": 0, "error": "", "finished": False}
                downloader.paused = False
            return True
        f = FETCHES.get(did)
        if f and not f.state.get("active"):
            FETCHES.pop(did, None)
        return True


def shutdown():
    server.stop = True
    try:
        VOICE.stop_speaking()
        if MIC and MIC.active:
            MIC.stop()
    except Exception:
        pass
    try:
        MCP.stop_all()
    except Exception:
        pass
    server.kill()
    images.stop()
    RUNNER.stop()


def initial_model():
    try:
        with open(data_file(), "r", encoding="utf-8") as f:
            want = json.load(f).get("settings", {}).get("model")
    except Exception:
        want = None
    models = [m for m in list_local_models() if m["kind"] == "chat"]
    for m in models:
        if want and m["path"] == want:
            return m["path"]
    return fallback_model()


TURBO_SPEC = "ngram-mod"


def install_update_cli(path):
    """Moku.exe --install-update <zip>: same install path as the window, without the window."""
    info = UPDATES.check(path)
    if not info.get("ok"):
        sys.exit(2)
    UPDATES.start(path)
    while UPDATES.state["phase"] in ("verify", "unpack"):
        time.sleep(0.3)
    sys.exit(0 if UPDATES.handover() else 3)


def uitest_cli(out):
    """Moku.exe --uitest <out.json>: load KaTeX and Mermaid in a hidden window of the real app and record what happened."""
    result, done = {}, threading.Event()

    class Reporter:
        def report(self, data):
            result.update(json.loads(data))
            done.set()
            return True

    w = webview.create_window("Moku UI test", os.path.join(UI_DIR, "uitest.html"), js_api=Reporter(), hidden=True)

    def run():
        done.wait(45)
        with open(out, "w", encoding="utf-8") as f:
            json.dump(result or {"error": "timeout"}, f)
        w.destroy()

    webview.start(run)
    sys.exit(0)


def _files_selftest():
    """Reads a tiny PDF and Word file with the real file reader, to prove PDF/Office support is inside the packaged app."""
    import tempfile
    import zipfile
    d = tempfile.mkdtemp()
    stream = "BT /F1 18 Tf 20 100 Td (hello pdf world) Tj ET"
    objs = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
            "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
            f"<< /Length {len(stream)} >>\nstream\n{stream}\nendstream", "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"]
    body, offs = "%PDF-1.4\n", []
    for i, o in enumerate(objs, 1):
        offs.append(len(body))
        body += f"{i} 0 obj\n{o}\nendobj\n"
    x = len(body)
    body += f"xref\n0 {len(objs) + 1}\n0000000000 65535 f \n" + "".join(f"{o:010d} 00000 n \n" for o in offs)
    body += f"trailer\n<< /Size {len(objs) + 1} /Root 1 0 R >>\nstartxref\n{x}\n%%EOF"
    pdf = os.path.join(d, "t.pdf")
    with open(pdf, "wb") as f:
        f.write(body.encode("latin-1"))
    docx = os.path.join(d, "t.docx")
    with zipfile.ZipFile(docx, "w") as z:
        z.writestr("word/document.xml", '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>hello word world</w:t></w:r></w:p></w:body></w:document>')
    r1, r2 = docread.extract(pdf), docread.extract(docx)
    shutil.rmtree(d, ignore_errors=True)
    return {"pdf": (r1.get("text") or r1.get("error") or "")[:70], "docx": (r2.get("text") or r2.get("error") or "")[:70]}


OLD_EXES = ("Moku.exe", "Quasar.exe")   # earlier names of the program; update zips still carry copies for old updaters
OLD_LINKS = ("Moku.lnk", "Quasar.lnk")


def rename_shortcuts():
    """The app was called Moku, then Quasar: point its Start menu / desktop shortcuts and its Installed apps entry at
    Orlune.exe, and remove the old program copies once it runs under its own name."""
    if not FROZEN:
        return
    try:
        import ctypes
        import winreg
        exe = os.path.join(APP_DIR, "Orlune.exe")
        if not os.path.isfile(exe):
            return
        buf = ctypes.create_unicode_buffer(260)
        for csidl in (0x02, 0x10):  # Start menu programs, desktop
            ctypes.windll.shell32.SHGetFolderPathW(None, csidl, None, 0, buf)
            new = os.path.join(buf.value, DISPLAY_NAME + ".lnk")
            for old in [os.path.join(buf.value, n) for n in OLD_LINKS]:
                if not os.path.isfile(old):
                    continue
                if os.path.isfile(new):  # already made: just drop the old one
                    os.remove(old)
                    continue
                env = dict(os.environ, Q_LNK=new, Q_EXE=exe, Q_DIR=APP_DIR)
                ps = ("$s=(New-Object -ComObject WScript.Shell).CreateShortcut($env:Q_LNK);$s.TargetPath=$env:Q_EXE;"
                      "$s.WorkingDirectory=$env:Q_DIR;$s.IconLocation=$env:Q_EXE;$s.Save()")
                r = subprocess.run(["powershell", "-NoProfile", "-NonInteractive", "-Command", ps], env=env,
                                   creationflags=0x08000000, capture_output=True, timeout=30)
                if r.returncode == 0 and os.path.isfile(new):
                    os.remove(old)
        key = r"Software\Microsoft\Windows\CurrentVersion\Uninstall\Moku"
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, key, 0, winreg.KEY_SET_VALUE) as k:
            winreg.SetValueEx(k, "DisplayName", 0, winreg.REG_SZ, DISPLAY_NAME)
            winreg.SetValueEx(k, "Publisher", 0, winreg.REG_SZ, DISPLAY_NAME)
            winreg.SetValueEx(k, "DisplayIcon", 0, winreg.REG_SZ, exe)
    except Exception:
        pass
    if not os.path.isfile(os.path.join(APP_DIR, "Orlune.exe")):
        return
    running_new = os.path.basename(sys.executable).lower() == "orlune.exe"
    for name in OLD_EXES:
        old_exe = os.path.join(APP_DIR, name)
        if not os.path.isfile(old_exe) or os.path.basename(sys.executable).lower() == name.lower():
            if os.path.isfile(old_exe):  # this is the copy that is running right now: hide it, remove it next time
                try:
                    import ctypes
                    ctypes.windll.kernel32.SetFileAttributesW(old_exe, 0x02)
                except Exception:
                    pass
            continue
        try:
            if running_new:
                os.remove(old_exe)
            else:
                import ctypes
                ctypes.windll.kernel32.SetFileAttributesW(old_exe, 0x02)
        except Exception:
            pass


def selftest_cli(out):
    """Moku.exe --selftest <out.json>: run two tiny programs through the real runner and record what happened."""
    try:
        docs = os.path.join(os.path.expanduser("~"), "Documents", "moku_selftest_should_not_exist.txt")
        a = RUNNER.run("print(6*7)", timeout=20)
        b = RUNNER.run(f"open(r'{docs}','w').write('x')", timeout=20)
        c = RUNNER.run("from sympy import *\nx = symbols('x')\nprint(factor(x**4 - 1), integrate(x**2, x))", timeout=60)
        res = {"print": a["output"], "write_blocked": b["blocked"] and not os.path.exists(docs), "write_output": b["output"][-160:],
               "sympy": c["output"][-120:], "web": webtools.search("python sympy", 1)[:90], "files": _files_selftest()}
    except BaseException:
        import traceback
        res = {"error": traceback.format_exc()}
    with open(out, "w", encoding="utf-8") as f:
        json.dump(res, f)
    sys.exit(0)


def main():
    if "--uitest" in sys.argv[:-1]:
        return uitest_cli(sys.argv[sys.argv.index("--uitest") + 1])
    if "--selftest" in sys.argv[:-1]:
        return selftest_cli(sys.argv[sys.argv.index("--selftest") + 1])
    if "--install-update" in sys.argv[:-1]:
        return install_update_cli(sys.argv[sys.argv.index("--install-update") + 1])
    atexit.register(shutdown)
    SPECS.scan_async()
    try:  # ULTRAMODE's speed boost is an engine option: set it before the first load, not after
        with open(data_file(), "r", encoding="utf-8") as f:
            if json.load(f).get("settings", {}).get("mode") == "ultramode":
                server.spec = TURBO_SPEC
    except Exception:
        pass
    server.load(initial_model())
    global WINDOW
    rename_shortcuts()
    MCP.start_all()
    global HOTKEYS

    def on_hotkey(name):
        """Ctrl+Alt+Q: quick question about the copied text. Ctrl+Alt+S: ask about the screen (captured before Orlune shows)."""
        try:
            payload = {"kind": name}
            if name == "quick":
                payload["text"] = screen.clipboard_text()[:20000]
            elif name == "screen":
                png, w, h = screen.capture_png()
                payload["png"] = base64.b64encode(png).decode()
            if WINDOW:
                WINDOW.restore(); WINDOW.show()
                screen.bring_to_front(DISPLAY_NAME)
                WINDOW.evaluate_js("window.onHotkey && window.onHotkey(" + json.dumps(payload) + ")")
        except Exception:
            pass
    HOTKEYS = screen.Hotkeys(on_hotkey)
    classic = os.path.isfile(CLASSIC_FLAG)
    window = WINDOW = webview.create_window(DISPLAY_NAME, os.path.join(UI_DIR, "index.html"), js_api=Api(),
                                   width=1180, height=780, min_size=(820, 560), background_color="#1a1a1a",
                                   frameless=not classic, easy_drag=False)
    window.events.closed += shutdown

    def wire_drop():
        """Dropping a Moku-Update zip anywhere on the window starts the update."""
        try:
            from webview.dom import DOMEventHandler

            def on_drop(e):
                items = []
                for f in (e.get("dataTransfer") or {}).get("files") or []:
                    path = f.get("pywebviewFullPath") or ""
                    if path.lower().endswith(".zip"):
                        window.evaluate_js(f"window.onUpdateFile && onUpdateFile({json.dumps(path)})")
                        return
                    if path:
                        items.append({"path": path, "dir": os.path.isdir(path)})
                if items:  # files and folders dropped on the message box: the page decides what to do with them
                    window.evaluate_js(f"window.onPathsDropped && onPathsDropped({json.dumps(items)})")
            window.dom.document.events.drop += DOMEventHandler(on_drop, True, False)
        except Exception:
            pass  # the Settings button still works
    window.events.loaded += wire_drop
    webview.start()
    shutdown()


if __name__ == "__main__":
    main()
