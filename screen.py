"""Screenshots and global hotkeys for Quasar, using only Windows' own APIs (no extra libraries).
capture_png(): the whole virtual screen (all monitors) as PNG bytes, sharp on scaled displays.
Hotkeys: Ctrl+Alt+Q opens a quick question (with the copied text), Ctrl+Alt+S asks about the screen."""
import ctypes
import struct
import threading
import zlib
from ctypes import wintypes

user32, gdi32, kernel32 = ctypes.windll.user32, ctypes.windll.gdi32, ctypes.windll.kernel32


class BITMAPINFOHEADER(ctypes.Structure):
    _fields_ = [("biSize", wintypes.DWORD), ("biWidth", wintypes.LONG), ("biHeight", wintypes.LONG), ("biPlanes", wintypes.WORD),
                ("biBitCount", wintypes.WORD), ("biCompression", wintypes.DWORD), ("biSizeImage", wintypes.DWORD),
                ("biXPelsPerMeter", wintypes.LONG), ("biYPelsPerMeter", wintypes.LONG), ("biClrUsed", wintypes.DWORD), ("biClrImportant", wintypes.DWORD)]


def _png(width, height, rgb_rows):
    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)
    raw = b"".join(b"\x00" + row for row in rgb_rows)
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(raw, 6)) + chunk(b"IEND", b""))


def capture_png(max_width=2560):
    """Capture every monitor. Large captures are scaled down to max_width to keep them quick for the model."""
    try:
        user32.SetThreadDpiAwarenessContext(ctypes.c_void_p(-4))  # per-monitor aware: real pixels, not scaled ones
    except Exception:
        pass
    # the monitor the mouse is on (one readable screen, not every monitor squeezed together)
    class MONITORINFO(ctypes.Structure):
        _fields_ = [("cbSize", wintypes.DWORD), ("rcMonitor", wintypes.RECT), ("rcWork", wintypes.RECT), ("dwFlags", wintypes.DWORD)]
    pt = wintypes.POINT(); user32.GetCursorPos(ctypes.byref(pt))
    user32.MonitorFromPoint.restype = ctypes.c_void_p
    mon = user32.MonitorFromPoint(pt, 2)  # MONITOR_DEFAULTTONEAREST
    mi = MONITORINFO(); mi.cbSize = ctypes.sizeof(mi)
    if mon and user32.GetMonitorInfoW(ctypes.c_void_p(mon), ctypes.byref(mi)):
        r = mi.rcMonitor; x, y, w, h = r.left, r.top, r.right - r.left, r.bottom - r.top
    else:
        x, y, w, h = 0, 0, user32.GetSystemMetrics(0), user32.GetSystemMetrics(1)
    sdc = user32.GetDC(None)
    mdc = gdi32.CreateCompatibleDC(sdc)
    tw, th = (w, h) if w <= max_width else (max_width, int(h * max_width / w))
    bmp = gdi32.CreateCompatibleBitmap(sdc, tw, th)
    old = gdi32.SelectObject(mdc, bmp)
    gdi32.SetStretchBltMode(mdc, 4)  # HALFTONE: smooth downscale
    gdi32.StretchBlt(mdc, 0, 0, tw, th, sdc, x, y, w, h, 0x00CC0020 | 0x40000000)  # SRCCOPY | CAPTUREBLT
    bi = BITMAPINFOHEADER()
    bi.biSize, bi.biWidth, bi.biHeight, bi.biPlanes, bi.biBitCount, bi.biCompression = ctypes.sizeof(bi), tw, -th, 1, 32, 0
    buf = ctypes.create_string_buffer(tw * th * 4)
    gdi32.GetDIBits(mdc, bmp, 0, th, buf, ctypes.byref(bi), 0)
    gdi32.SelectObject(mdc, old); gdi32.DeleteObject(bmp); gdi32.DeleteDC(mdc); user32.ReleaseDC(None, sdc)
    bgra = buf.raw
    rgb = bytearray(tw * th * 3)
    rgb[0::3], rgb[1::3], rgb[2::3] = bgra[2::4], bgra[1::4], bgra[0::4]
    stride = tw * 3
    return _png(tw, th, [bytes(rgb[i:i + stride]) for i in range(0, len(rgb), stride)]), tw, th


def clipboard_text():
    """The text on the clipboard, or ''."""
    CF_UNICODETEXT = 13
    user32.GetClipboardData.restype = ctypes.c_void_p
    kernel32.GlobalLock.restype = ctypes.c_void_p
    kernel32.GlobalLock.argtypes = [ctypes.c_void_p]
    kernel32.GlobalUnlock.argtypes = [ctypes.c_void_p]
    if not user32.OpenClipboard(None):
        return ""
    try:
        h = user32.GetClipboardData(CF_UNICODETEXT)
        if not h:
            return ""
        p = kernel32.GlobalLock(h)
        try:
            return ctypes.wstring_at(p) if p else ""
        finally:
            kernel32.GlobalUnlock(h)
    finally:
        user32.CloseClipboard()


class Hotkeys:
    """Registers system-wide hotkeys on their own thread and calls on_hotkey(name) when one is pressed."""
    MOD_ALT, MOD_CONTROL, MOD_NOREPEAT, WM_HOTKEY = 0x1, 0x2, 0x4000, 0x0312
    KEYS = {1: ("quick", 0x51), 2: ("screen", 0x53)}  # Ctrl+Alt+Q, Ctrl+Alt+S

    def __init__(self, on_hotkey):
        self.on_hotkey, self.ok = on_hotkey, {}
        threading.Thread(target=self._run, daemon=True).start()

    def _run(self):
        for hid, (name, vk) in self.KEYS.items():
            self.ok[name] = bool(user32.RegisterHotKey(None, hid, self.MOD_CONTROL | self.MOD_ALT | self.MOD_NOREPEAT, vk))
        msg = wintypes.MSG()
        while user32.GetMessageW(ctypes.byref(msg), None, 0, 0) > 0:
            if msg.message == self.WM_HOTKEY and msg.wParam in self.KEYS:
                try:
                    self.on_hotkey(self.KEYS[msg.wParam][0])
                except Exception:
                    pass


def bring_to_front(title):
    """Restore and focus the Quasar window (Windows only lets a background app do this right after a hotkey)."""
    hwnd = user32.FindWindowW(None, title)
    if hwnd:
        user32.ShowWindow(hwnd, 9)  # SW_RESTORE
        user32.SetForegroundWindow(hwnd)
    return bool(hwnd)


if __name__ == "__main__":
    import time
    t = time.time()
    png, w, h = capture_png()
    print("captured", w, "x", h, len(png) // 1024, "KB in", round(time.time() - t, 2), "s")
    open("screen_test.png", "wb").write(png)
    print("clipboard:", repr(clipboard_text()[:60]))
