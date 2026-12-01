"""Scan this PC once at startup (in the background) and judge how well a model file will run on it."""
import ctypes
import json
import os
import re
import shutil
import subprocess
import threading
import time
import winreg

CREATE_NO_WINDOW = 0x08000000
GB = 1024 ** 3


class _MEM(ctypes.Structure):
    _fields_ = [("dwLength", ctypes.c_ulong), ("dwMemoryLoad", ctypes.c_ulong), ("ullTotalPhys", ctypes.c_ulonglong),
                ("ullAvailPhys", ctypes.c_ulonglong), ("ullTotalPageFile", ctypes.c_ulonglong),
                ("ullAvailPageFile", ctypes.c_ulonglong), ("ullTotalVirtual", ctypes.c_ulonglong),
                ("ullAvailVirtual", ctypes.c_ulonglong), ("sullAvailExtendedVirtual", ctypes.c_ulonglong)]


def _ram():
    m = _MEM()
    m.dwLength = ctypes.sizeof(_MEM)
    ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(m))
    return m.ullTotalPhys, m.ullAvailPhys


def _cpu():
    try:
        with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, r"HARDWARE\DESCRIPTION\System\CentralProcessor\0") as k:
            return re.sub(r"\s+", " ", winreg.QueryValueEx(k, "ProcessorNameString")[0]).strip()
    except OSError:
        return "Unknown CPU"


def _gpus(server_exe):
    """Graphics cards as the engine sees them (correct memory sizes, unlike WMI which caps at 4 GB)."""
    out = []
    try:
        r = subprocess.run([server_exe, "--list-devices"], capture_output=True, text=True, timeout=60,
                           creationflags=CREATE_NO_WINDOW, cwd=os.path.dirname(server_exe))
        for line in (r.stdout + r.stderr).splitlines():
            m = re.match(r"\s*(\w+\d*):\s*(.+?)\s*\((\d+)\s*MiB,\s*(\d+)\s*MiB free\)", line)
            if m:
                out.append({"id": m.group(1), "name": m.group(2), "vram": int(m.group(3)) * 1024 ** 2,
                            "free": int(m.group(4)) * 1024 ** 2})
    except Exception:
        pass
    return out


class Specs:
    def __init__(self, server_exe, data_dir, models_dir):
        self.exe, self.file, self.models_dir = server_exe, os.path.join(data_dir, "specs.json"), models_dir
        self.info = None
        try:
            with open(self.file, encoding="utf-8") as f:
                self.info = json.load(f)
        except Exception:
            pass

    def scan_async(self):
        threading.Thread(target=self.scan, daemon=True).start()

    def scan(self):
        total, free = _ram()
        gpus = _gpus(self.exe)
        best = max(gpus, key=lambda g: g["vram"]) if gpus else None
        info = {"cpu": _cpu(), "cores": os.cpu_count() or 0, "ram": total, "ram_free": free,
                "gpu": best["name"] if best else "", "vram": best["vram"] if best else 0, "gpus": gpus,
                "disk_free": shutil.disk_usage(self.models_dir).free, "scanned": int(time.time())}
        info["tier"] = self.tier(info)
        self.info = info
        try:
            with open(self.file, "w", encoding="utf-8") as f:
                json.dump(info, f)
        except OSError:
            pass
        return info

    @staticmethod
    def tier(i):
        v = i.get("vram", 0) / GB
        if v >= 16:
            return "Powerful: big models run fast on your graphics card"
        if v >= 10:
            return "Strong: 7 to 14B models run fast on your graphics card"
        if v >= 6:
            return "Good: 7 to 9B models run on your graphics card"
        if v >= 3:
            return "Basic: small models (up to 4B) run on your graphics card"
        return "CPU only: small models work, bigger ones will be slow"

    def fit(self, size, kind="chat"):
        """How a file of this size will run: (level, label). Leaves room for context, vision and Windows."""
        i = self.info or {}
        vram, ram = i.get("vram", 0), i.get("ram", 0)
        reserve = 1.8 * GB if kind == "chat" else 1.2 * GB
        if not size:
            return "unknown", "Size unknown"
        if vram and size + reserve <= vram:
            return "great", "Runs fully on your graphics card"
        if vram and size <= vram + ram * 0.5:
            return "ok", "Splits between graphics card and memory, slower"
        if size <= ram * 0.7:
            return "slow", "CPU only on this PC, slow"
        return "no", "Too big for this PC"
