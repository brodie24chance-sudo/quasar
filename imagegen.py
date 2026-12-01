"""Image generation for Moku, using stable-diffusion.cpp's sd-server (kept in resources\\sd so its ggml DLLs never
mix with the text engine's). The engine starts on first use and stops after a few idle minutes to free memory."""
import base64
import os
import random
import re
import secrets
import socket
import subprocess
import threading
import time

import requests

CREATE_NO_WINDOW = 0x08000000
IDLE_STOP = 300  # seconds

# Curated image models: pinned to one commit, checked against the SHA-256 Hugging Face publishes.
CATALOG = [
    {"id": "sdxl-turbo", "name": "SDXL Turbo", "file": "sd_xl_turbo_1.0_fp16.safetensors", "size": 6938081905,
     "sha": "e869ac7d6942cb327d68d5ed83a40447aadf20e0c3358d98b2cc9e270db0da26",
     "url": "https://huggingface.co/stabilityai/sdxl-turbo/resolve/71153311d3dbb46851df1931d3ca6e939de83304/sd_xl_turbo_1.0_fp16.safetensors",
     "about": "Fast and good looking. Best with a graphics card that has 8 GB or more.",
     "defaults": {"steps": 4, "cfg": 1.0, "width": 512, "height": 512, "sampler": "euler_a"}},
    {"id": "sd15", "name": "Stable Diffusion 1.5", "file": "stable-diffusion-v1-5-pruned-emaonly-Q8_0.gguf", "size": 1763578176,
     "sha": "d0555243938c62faeefb4ac93f6c7a053ad373a4290c5256bce229aeb193bf94",
     "url": "https://huggingface.co/second-state/stable-diffusion-v1-5-GGUF/resolve/031b5f5df991f511b3f5fa8fed6d99048ababb69/stable-diffusion-v1-5-pruned-emaonly-Q8_0.gguf",
     "about": "Small and runs on almost any PC. Lower quality, slower to get a good result.",
     "defaults": {"steps": 24, "cfg": 7.0, "width": 512, "height": 512, "sampler": "euler_a"}},
]

# ---------------------------------------------------------------- safety
# All prompt checks live in safety.py so they can be replaced in one place.
from safety import check as safety_check  # noqa: E402


# ---------------------------------------------------------------- engine
def _free_port():
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    port = s.getsockname()[1]
    s.close()
    return port


class ImageEngine:
    def __init__(self, sd_dir, models_dir, job, log_file):
        self.sd_dir, self.models_dir, self.job, self.log_file = sd_dir, models_dir, job, log_file
        self.exe = os.path.join(sd_dir, "sd-server.exe")
        self.proc, self.port, self.model_id = None, 0, None
        self.last_used = 0
        self.lock = threading.RLock()
        self.busy = False
        self.status = {"state": "off", "message": ""}
        threading.Thread(target=self._idle_watch, daemon=True).start()

    def catalog(self):
        out = []
        for m in CATALOG:
            p = os.path.join(self.models_dir, m["file"])
            out.append({k: m[k] for k in ("id", "name", "size", "about", "defaults")} |
                       {"installed": os.path.isfile(p) and os.path.getsize(p) == m["size"]})
        return out

    def model(self, mid):
        return next((m for m in CATALOG if m["id"] == mid), None)

    def stop(self):
        with self.lock:
            p, self.proc = self.proc, None
            self.model_id = None
            self.status = {"state": "off", "message": ""}
        if p and p.poll() is None:
            subprocess.run(["taskkill", "/F", "/T", "/PID", str(p.pid)], capture_output=True, creationflags=CREATE_NO_WINDOW)

    def _idle_watch(self):
        while True:
            time.sleep(20)
            if self.proc and not self.busy and time.time() - self.last_used > IDLE_STOP:
                self.stop()

    def _start(self, mid):
        m = self.model(mid)
        path = os.path.join(self.models_dir, m["file"])
        if not os.path.isfile(path):
            raise RuntimeError(f"{m['name']} is not downloaded yet. Get it in Models > Image models.")
        if not os.path.isfile(self.exe):
            raise RuntimeError("The image engine is missing from this install.")
        self.stop()
        self.port = _free_port()
        self.status = {"state": "loading", "message": f"Loading {m['name']}"}
        log = open(self.log_file, "ab")
        log.write(f"\n=== sd-server {m['file']} ===\n".encode())
        cmd = [self.exe, "-m", path, "--listen-ip", "127.0.0.1", "--listen-port", str(self.port),
               "--vae-tiling", "--max-pending-jobs", "4"]
        p = subprocess.Popen(cmd, cwd=self.sd_dir, stdout=log, stderr=log, stdin=subprocess.DEVNULL,
                             creationflags=CREATE_NO_WINDOW)
        if self.job:
            self.job.add(p)
        self.proc, self.model_id = p, mid
        t0 = time.time()
        while time.time() - t0 < 300:
            if p.poll() is not None:
                self.proc = None
                raise RuntimeError("The image engine stopped while loading. The model may not fit in memory.")
            try:
                requests.get(f"http://127.0.0.1:{self.port}/sdapi/v1/options", timeout=2)
                self.status = {"state": "ready", "message": ""}
                return
            except requests.RequestException:
                time.sleep(0.7)
        self.stop()
        raise RuntimeError("The image engine took too long to start.")

    def progress(self):
        out = dict(self.status)
        if self.proc and self.busy:
            try:
                r = requests.get(f"http://127.0.0.1:{self.port}/sdapi/v1/progress", timeout=2).json()
                out["progress"] = r.get("progress", 0)
                st = r.get("state") or {}
                out["step"], out["steps"] = st.get("sampling_step", 0), st.get("sampling_steps", 0)
            except Exception:
                pass
        return out

    def generate(self, mid, prompt, negative, width, height, steps, cfg, seed, sampler, init_png=None, strength=0.5):
        with self.lock:
            self.busy = True
            try:
                if self.model_id != mid or not self.proc or self.proc.poll() is not None:
                    self._start(mid)
                self.status = {"state": "generating", "message": ""}
                seed = int(seed) if seed not in (None, "", -1) else random.randint(1, 2 ** 31 - 1)
                body = {"prompt": prompt, "negative_prompt": negative or "", "width": int(width), "height": int(height),
                        "steps": int(steps), "cfg_scale": float(cfg), "seed": seed, "batch_size": 1,
                        "sampler_name": sampler or "euler_a"}
                route = "txt2img"
                if init_png:
                    body.update(init_images=[base64.b64encode(init_png).decode()], denoising_strength=float(strength))
                    route = "img2img"
                t0 = time.time()
                try:
                    r = requests.post(f"http://127.0.0.1:{self.port}/sdapi/v1/{route}", json=body, timeout=1800)
                except requests.RequestException:
                    dead = not self.proc or self.proc.poll() is not None
                    self.stop()
                    raise RuntimeError("The image engine crashed. It probably ran out of graphics memory." if dead
                                       else "The image engine stopped responding.")
                if r.status_code != 200:
                    raise RuntimeError(f"Image engine error {r.status_code}: {r.text[:200]}")
                imgs = r.json().get("images") or []
                if not imgs:
                    raise RuntimeError("The image engine returned no image.")
                return {"png": base64.b64decode(imgs[0]), "seed": seed, "ms": int((time.time() - t0) * 1000)}
            finally:
                self.busy = False
                self.last_used = time.time()
                if self.proc:
                    self.status = {"state": "ready", "message": ""}


def new_image_id():
    return time.strftime("%Y%m%d-%H%M%S") + "-" + secrets.token_hex(3)
