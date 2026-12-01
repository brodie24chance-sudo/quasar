"""How much graphics-card memory is in use, read from the same Windows counter Task Manager shows
(\\GPU Adapter Memory(*)\\Dedicated Usage). Works for NVIDIA, AMD and Intel without vendor tools. Returns None if
Windows has no such counter."""
import ctypes
import threading
from ctypes import wintypes

PDH_FMT_LARGE = 0x00000400
PDH_MORE_DATA = 0x800007D2


class _Value(ctypes.Structure):
    _fields_ = [("CStatus", wintypes.DWORD), ("_pad", wintypes.DWORD), ("largeValue", ctypes.c_longlong)]


class _Item(ctypes.Structure):
    _fields_ = [("szName", wintypes.LPWSTR), ("FmtValue", _Value)]


class GpuMemory:
    def __init__(self):
        self.lock = threading.Lock()
        self.q = self.c = None
        try:
            self.pdh = ctypes.WinDLL("pdh")
            q, c = wintypes.HANDLE(), wintypes.HANDLE()
            if self.pdh.PdhOpenQueryW(None, None, ctypes.byref(q)) != 0:
                return
            if self.pdh.PdhAddEnglishCounterW(q, "\\GPU Adapter Memory(*)\\Dedicated Usage", None, ctypes.byref(c)) != 0:
                return
            self.pdh.PdhCollectQueryData(q)
            self.q, self.c = q, c
        except Exception:
            self.q = None

    def used(self):
        """Bytes of dedicated video memory in use on the busiest adapter, or None."""
        if not self.q:
            return None
        with self.lock:
            try:
                if self.pdh.PdhCollectQueryData(self.q) != 0:
                    return None
                size, count = wintypes.DWORD(0), wintypes.DWORD(0)
                r = self.pdh.PdhGetFormattedCounterArrayW(self.c, PDH_FMT_LARGE, ctypes.byref(size), ctypes.byref(count), None)
                if (r & 0xFFFFFFFF) != PDH_MORE_DATA or not size.value:
                    return None
                buf = ctypes.create_string_buffer(size.value)
                if self.pdh.PdhGetFormattedCounterArrayW(self.c, PDH_FMT_LARGE, ctypes.byref(size), ctypes.byref(count), buf) != 0:
                    return None
                items = ctypes.cast(buf, ctypes.POINTER(_Item))
                vals = [items[i].FmtValue.largeValue for i in range(count.value) if items[i].FmtValue.CStatus in (0, 1)]
                return max(vals) if vals else None
            except Exception:
                return None


GPU = GpuMemory()

if __name__ == "__main__":
    import time
    for _ in range(3):
        u = GPU.used()
        print("dedicated in use:", None if u is None else f"{u / 1024**3:.2f} GB")
        time.sleep(0.5)
