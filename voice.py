"""Voice for Orlune, fully offline once installed:
  * Recorder: the microphone through Windows' own audio API (winmm), 16 kHz mono, so no browser permission is involved.
  * listen(): speech to text with whisper.cpp (whisper-cli.exe + ggml-base.bin).
  * speak(): natural speech with Piper (piper.exe + an English voice), played with winsound.
Both parts are optional downloads (pinned URLs, SHA-256 checked) into %LOCALAPPDATA%\\Moku\\voice."""
import array
import ctypes
import os
import subprocess
import tempfile
import threading
import time
import wave
import winsound
import zipfile
from ctypes import wintypes

NO_WINDOW = 0x08000000

PARTS = {
    "listen": [
        {"name": "Speech recognition (whisper.cpp)", "file": "whisper-bin-x64.zip", "size": 9168428,
         "sha": "ecca07b277d943e9b9f4712856a144b857271a6b333104e511e1988e80db582b",
         "url": "https://github.com/ggml-org/whisper.cpp/releases/download/b5907/whisper-bin-x64.zip", "unzip": "whisper"},
        {"name": "Speech model (whisper base)", "file": "ggml-base.bin", "size": 147951465,
         "sha": "60ed5bc3dd14eea856493d334349b405782ddcaf0028d4b5df4088345fba2efe",
         "url": "https://huggingface.co/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1/ggml-base.bin"},
    ],
    "speak": [
        {"name": "Natural voices (Piper)", "file": "piper_windows_amd64.zip", "size": 22477236,
         "sha": "f3c58906402b24f3a96d92145f58acba6d86c9b5db896d207f78dc80811efcea",
         "url": "https://github.com/rhasspy/piper/releases/download/2023.11.14-2/piper_windows_amd64.zip", "unzip": "piper"},
        {"name": "English voice (Lessac)", "file": "en_US-lessac-medium.onnx", "size": 63201294,
         "sha": "5efe09e69902187827af646e1a6e9d269dee769f9877d17b16b1b46eeaaf019f",
         "url": "https://huggingface.co/rhasspy/piper-voices/resolve/a2a2ad2739cb8a08e4fca97d6d08cd635d8333b7/en/en_US/lessac/medium/en_US-lessac-medium.onnx"},
        {"name": "English voice settings", "file": "en_US-lessac-medium.onnx.json", "size": 4885,
         "sha": "efe19c417bed055f2d69908248c6ba650fa135bc868b0e6abb3da181dab690a0",
         "url": "https://huggingface.co/rhasspy/piper-voices/resolve/a2a2ad2739cb8a08e4fca97d6d08cd635d8333b7/en/en_US/lessac/medium/en_US-lessac-medium.onnx.json"},
    ],
}


class Voice:
    def __init__(self, root):
        self.root = root
        os.makedirs(root, exist_ok=True)

    # ---------- install state ----------
    def _path(self, *p):
        return os.path.join(self.root, *p)

    def whisper_exe(self):
        for d, _, fs in os.walk(self._path("whisper")):
            if "whisper-cli.exe" in fs:
                return os.path.join(d, "whisper-cli.exe")
        return None

    def piper_exe(self):
        for d, _, fs in os.walk(self._path("piper")):
            if "piper.exe" in fs:
                return os.path.join(d, "piper.exe")
        return None

    def ready(self, kind):
        if kind == "listen":
            return bool(self.whisper_exe()) and os.path.isfile(self._path("ggml-base.bin"))
        return bool(self.piper_exe()) and os.path.isfile(self._path("en_US-lessac-medium.onnx")) and os.path.isfile(self._path("en_US-lessac-medium.onnx.json"))

    def finish_install(self, kind):
        """After the downloads: unpack the program zips (only inside the voice folder) and delete them."""
        for part in PARTS[kind]:
            if not part.get("unzip"):
                continue
            z = self._path(part["file"])
            if not os.path.isfile(z):
                continue
            dest = os.path.abspath(self._path(part["unzip"])) + os.sep
            with zipfile.ZipFile(z) as zf:
                for info in zf.infolist():
                    target = os.path.abspath(os.path.join(dest, info.filename))
                    if not target.startswith(dest):
                        continue  # never write outside the voice folder
                    if info.is_dir():
                        os.makedirs(target, exist_ok=True)
                        continue
                    os.makedirs(os.path.dirname(target), exist_ok=True)
                    with zf.open(info) as src, open(target, "wb") as out:
                        out.write(src.read())
            try:
                os.remove(z)
            except OSError:
                pass
        return self.ready(kind)

    # ---------- speech to text ----------
    def listen(self, wav_path):
        exe = self.whisper_exe()
        if not exe or not os.path.isfile(self._path("ggml-base.bin")):
            raise RuntimeError("Voice input is not installed yet.")
        r = subprocess.run([exe, "-m", self._path("ggml-base.bin"), "-f", wav_path, "-nt", "-np", "-l", "auto",
                            "--prompt", "Orlune, an AI app. Roblox, Luau, Python, code."],
                           capture_output=True, timeout=180, creationflags=NO_WINDOW, cwd=os.path.dirname(exe))
        text = r.stdout.decode("utf-8", errors="replace").strip()
        return " ".join(line.strip() for line in text.splitlines() if line.strip() and not line.strip().startswith("[")).strip()

    # ---------- text to speech ----------
    def speak(self, text):
        exe = self.piper_exe()
        if not exe or not self.ready("speak"):
            raise RuntimeError("Natural voices are not installed yet.")
        out = os.path.join(tempfile.gettempdir(), "orlune_speak.wav")
        self.stop_speaking()
        r = subprocess.run([exe, "-m", self._path("en_US-lessac-medium.onnx"), "-f", out], input=text.encode("utf-8"),
                           capture_output=True, timeout=300, creationflags=NO_WINDOW, cwd=os.path.dirname(exe))
        if not os.path.isfile(out):
            raise RuntimeError("Piper could not make the audio: " + r.stderr.decode("utf-8", "replace")[-200:])
        winsound.PlaySound(out, winsound.SND_FILENAME | winsound.SND_ASYNC | winsound.SND_NODEFAULT)
        with wave.open(out) as w:
            return w.getnframes() / float(w.getframerate())

    def stop_speaking(self):
        try:
            winsound.PlaySound(None, 0)
        except Exception:
            pass


# ---------- microphone recording with winmm ----------
class WAVEFORMATEX(ctypes.Structure):
    _fields_ = [("wFormatTag", wintypes.WORD), ("nChannels", wintypes.WORD), ("nSamplesPerSec", wintypes.DWORD),
                ("nAvgBytesPerSec", wintypes.DWORD), ("nBlockAlign", wintypes.WORD), ("wBitsPerSample", wintypes.WORD), ("cbSize", wintypes.WORD)]


class WAVEHDR(ctypes.Structure):
    pass


WAVEHDR._fields_ = [("lpData", ctypes.c_void_p), ("dwBufferLength", wintypes.DWORD), ("dwBytesRecorded", wintypes.DWORD),
                    ("dwUser", ctypes.c_void_p), ("dwFlags", wintypes.DWORD), ("dwLoops", wintypes.DWORD),
                    ("lpNext", ctypes.c_void_p), ("reserved", ctypes.c_void_p)]


class WAVEINCAPSW(ctypes.Structure):
    _fields_ = [("wMid", wintypes.WORD), ("wPid", wintypes.WORD), ("vDriverVersion", wintypes.UINT), ("szPname", ctypes.c_wchar * 32),
                ("dwFormats", wintypes.DWORD), ("wChannels", wintypes.WORD), ("wReserved1", wintypes.WORD)]


def list_inputs():
    """Every microphone Windows knows about: [{id, name}]. Names are cut at 31 characters by the old audio API."""
    winmm, out = ctypes.windll.winmm, []
    for i in range(winmm.waveInGetNumDevs()):
        caps = WAVEINCAPSW()
        if winmm.waveInGetDevCapsW(i, ctypes.byref(caps), ctypes.sizeof(caps)) == 0:
            out.append({"id": i, "name": caps.szPname})
    return out


def device_id(name):
    """The id for a saved microphone name, or None for the Windows default."""
    for d in list_inputs():
        if d["name"] == name:
            return d["id"]
    return None


VIRTUAL = ("voicemod", "virtual", "mix", "stereo mix", "vb-audio", "cable", "voicemeeter", "obs", "loopback", "nvidia broadcast")


def pick_default():
    """When no microphone was chosen: Windows' first one, unless that is a virtual device (Voicemod, Elgato mixes, cables) that
    usually hears nothing and a real microphone exists. Returns an id, or None to let Windows decide."""
    devs = list_inputs()
    if not devs:
        return None
    if not any(v in devs[0]["name"].lower() for v in VIRTUAL):
        return None
    for d in devs:
        n = d["name"].lower()
        if not any(v in n for v in VIRTUAL) and ("microphone" in n or "mic" in n or "headset" in n or "usb" in n):
            return d["id"]
    for d in devs:
        if not any(v in d["name"].lower() for v in VIRTUAL):
            return d["id"]
    return None


def mic_test(seconds=2.6):
    """Open every microphone at once while the user speaks and report how loud each one heard them."""
    runs = []
    for d in list_inputs():
        r = Recorder()
        if r.start(d["id"]):
            runs.append((d, r))
    time.sleep(seconds)
    out = []
    for d, r in runs:
        peak = r.peak
        r.stop(save=False)
        out.append({"id": d["id"], "name": d["name"], "peak": round(peak, 3)})
    return sorted(out, key=lambda x: -x["peak"])


class Recorder:
    RATE, CHUNK = 16000, 4000  # 0.25 s buffers

    def __init__(self):
        self.winmm = ctypes.windll.winmm
        self.handle, self.active, self.frames, self.level, self.error, self.peak = None, False, [], 0.0, "", 0.0
        self.lock = threading.Lock()

    def start(self, device=None):
        """device: a microphone id from list_inputs(), or None for the Windows default (WAVE_MAPPER)."""
        if self.active:
            return True
        self.peak = 0.0
        fmt = WAVEFORMATEX(1, 1, self.RATE, self.RATE * 2, 2, 16, 0)
        h = wintypes.HANDLE()
        r = self.winmm.waveInOpen(ctypes.byref(h), 0xFFFFFFFF if device is None else device, ctypes.byref(fmt), None, None, 0)  # CALLBACK_NULL
        if r != 0:
            self.error = ("No microphone found, or Windows blocked it. Check Settings > Privacy & security > Microphone "
                          "and allow desktop apps.")
            return False
        self.handle, self.frames, self.active, self.error = h, [], True, ""
        self.bufs, self.hdrs = [], []
        for _ in range(8):
            buf = ctypes.create_string_buffer(self.CHUNK * 2)
            hdr = WAVEHDR(); hdr.lpData = ctypes.cast(buf, ctypes.c_void_p).value; hdr.dwBufferLength = self.CHUNK * 2
            self.winmm.waveInPrepareHeader(h, ctypes.byref(hdr), ctypes.sizeof(hdr))
            self.winmm.waveInAddBuffer(h, ctypes.byref(hdr), ctypes.sizeof(hdr))
            self.bufs.append(buf); self.hdrs.append(hdr)
        self.winmm.waveInStart(h)
        self.started = time.time()
        threading.Thread(target=self._pump, daemon=True).start()
        return True

    def _pump(self):
        while self.active:
            for i, hdr in enumerate(self.hdrs):
                if hdr.dwFlags & 1 and self.active:  # WHDR_DONE
                    data = ctypes.string_at(hdr.lpData, hdr.dwBytesRecorded)
                    with self.lock:
                        self.frames.append(data)
                    a = array.array("h", data)
                    self.level = min(1.0, (sum(abs(x) for x in a[::8]) / max(1, len(a[::8]))) / 6000.0) if a else 0.0
                    self.peak = max(self.peak, self.level)
                    hdr.dwFlags = 0
                    self.winmm.waveInPrepareHeader(self.handle, ctypes.byref(hdr), ctypes.sizeof(hdr))
                    self.winmm.waveInAddBuffer(self.handle, ctypes.byref(hdr), ctypes.sizeof(hdr))
            time.sleep(0.03)

    def stop(self, save=True):
        """Stop and write the recording as a 16 kHz WAV. Returns (path, seconds)."""
        if not self.active:
            return None, 0
        self.active = False
        time.sleep(0.06)
        self.winmm.waveInStop(self.handle); self.winmm.waveInReset(self.handle)
        for hdr in self.hdrs:
            if hdr.dwBytesRecorded and hdr.dwFlags & 1:
                self.frames.append(ctypes.string_at(hdr.lpData, hdr.dwBytesRecorded))
            self.winmm.waveInUnprepareHeader(self.handle, ctypes.byref(hdr), ctypes.sizeof(hdr))
        self.winmm.waveInClose(self.handle)
        self.handle = None
        data = b"".join(self.frames)
        if not save:
            return None, len(data) / (self.RATE * 2.0)
        path = os.path.join(tempfile.gettempdir(), "orlune_listen.wav")
        with wave.open(path, "wb") as w:
            w.setnchannels(1); w.setsampwidth(2); w.setframerate(self.RATE); w.writeframes(data)
        return path, len(data) / (self.RATE * 2.0)
