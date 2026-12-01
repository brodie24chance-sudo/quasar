"""Read a GGUF file's header to tell chat models from image models (or broken files) before loading them."""
import os
import re
import struct

_SIZES = {0: 1, 1: 1, 2: 2, 3: 2, 4: 4, 5: 4, 6: 4, 7: 1, 10: 8, 11: 8, 12: 8}
IMAGE_ARCH = re.compile(r"image|^flux|^sd(xl|\d)|^sd$|^wan|^ltx|hunyuan|cosmos|lumina|chroma|hidream|unet|^vae|^t5|^clip|"
                        r"diffusion|pixart|kolors|auraflow|mmdit|^z_image|^ovis_image")
_cache = {}


def _read_str(f):
    (n,) = struct.unpack("<Q", f.read(8))
    if n > 1 << 20:
        raise ValueError("bad string")
    return f.read(n).decode("utf-8", "replace")


def _skip(f, t):
    if t in _SIZES:
        f.seek(_SIZES[t], 1)
    elif t == 8:
        _read_str(f)
    elif t == 9:
        (et,) = struct.unpack("<I", f.read(4))
        (n,) = struct.unpack("<Q", f.read(8))
        if et in _SIZES:
            f.seek(_SIZES[et] * n, 1)
        else:
            for _ in range(n):
                _skip(f, et)
    else:
        raise ValueError("bad type")


def architecture(path):
    """Return the model's general.architecture, or None if the file is not a readable GGUF."""
    try:
        key = (path, os.path.getmtime(path), os.path.getsize(path))
    except OSError:
        return None
    if key in _cache:
        return _cache[key]
    arch = None
    try:
        with open(path, "rb") as f:
            if f.read(4) != b"GGUF":
                raise ValueError("not gguf")
            (ver,) = struct.unpack("<I", f.read(4))
            if ver < 2:
                raise ValueError("old gguf")
            _, kv = struct.unpack("<QQ", f.read(16))
            for _ in range(min(kv, 4096)):
                k = _read_str(f)
                (t,) = struct.unpack("<I", f.read(4))
                if k == "general.architecture" and t == 8:
                    arch = _read_str(f)
                    break
                _skip(f, t)
    except Exception:
        arch = None
    _cache[key] = arch
    return arch


def kind(path):
    """'chat', 'image' or 'broken'."""
    a = architecture(path)
    if not a:
        return "broken"
    return "image" if IMAGE_ARCH.search(a.lower()) else "chat"
