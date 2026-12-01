"""Verified downloads for Moku: resume, automatic retries and an incremental SHA-256 check.
A file only reaches its final name after its hash matches, so a bad download can never be used."""
import hashlib
import os
import threading
import time

import requests


class Fetch:
    """One background download. Poll .state from the UI."""

    def __init__(self, label, url, dest, size, sha):
        self.label, self.url, self.dest, self.size, self.sha = label, url, dest, size, sha
        self.state = {"active": True, "label": label, "done": 0, "total": size, "speed": 0, "eta": 0,
                      "error": "", "finished": False, "note": ""}
        self.cancel = False
        threading.Thread(target=self._run, daemon=True).start()

    def _hash_existing(self, part, h):
        self.state["note"] = "checking the part already downloaded"
        with open(part, "rb") as f:
            while True:
                buf = f.read(8 * 1024 * 1024)
                if not buf:
                    break
                h.update(buf)
        self.state["note"] = ""

    def _run(self):
        part = self.dest + ".part"
        try:
            os.makedirs(os.path.dirname(self.dest), exist_ok=True)
            h, have = hashlib.sha256(), os.path.getsize(part) if os.path.exists(part) else 0
            if have > self.size:
                os.remove(part)
                have = 0
            if have:
                self._hash_existing(part, h)
            attempt, last = 0, ""
            while have < self.size:
                if attempt >= 6:
                    raise RuntimeError(f"Download keeps failing ({last}). Try again later; it will resume.")
                if attempt:
                    self.state["note"] = f"connection dropped, retrying ({attempt}/5)"
                    time.sleep(min(30, 2 ** attempt))
                attempt += 1
                try:
                    headers = {"User-Agent": "Moku/1.0"}
                    if have:
                        headers["Range"] = f"bytes={have}-"
                    with requests.get(self.url, headers=headers, stream=True, timeout=(15, 60)) as r:
                        if r.status_code in (401, 403):
                            raise RuntimeError("This file needs a Hugging Face login.")
                        if r.status_code == 404:
                            raise RuntimeError("This file is no longer available online.")
                        if have and r.status_code != 206:
                            have, h = 0, hashlib.sha256()
                        r.raise_for_status()
                        t0, d0 = time.time(), have
                        self.state.update(done=have, note="")
                        with open(part, "ab" if have else "wb") as out:
                            for chunk in r.iter_content(1024 * 1024):
                                if self.cancel:
                                    self.state.update(active=False, error="Cancelled.")
                                    return
                                out.write(chunk)
                                h.update(chunk)
                                have += len(chunk)
                                self.state["done"] = have
                                dt = time.time() - t0
                                if dt > 1:
                                    self.state["speed"] = (have - d0) / dt
                                    self.state["eta"] = int((self.size - have) / max(self.state["speed"], 1))
                        if have > d0:
                            attempt = 0
                except RuntimeError:
                    raise
                except Exception as e:
                    last = type(e).__name__
                    have = os.path.getsize(part) if os.path.exists(part) else 0
                    h = hashlib.sha256()
                    if have:
                        self._hash_existing(part, h)
            self.state["note"] = "verifying"
            if h.hexdigest() != self.sha:
                os.remove(part)
                raise RuntimeError("The file failed its integrity check and was deleted. Try the download again.")
            for _ in range(120):  # virus scanners often hold a fresh large file for a while
                try:
                    os.replace(part, self.dest)
                    break
                except PermissionError:
                    self.state["note"] = "waiting for the virus scanner"
                    time.sleep(1)
            else:
                raise RuntimeError("Windows kept the file locked. Try again in a minute.")
            self.state.update(active=False, finished=True, note="")
        except Exception as e:
            self.state.update(active=False, error=str(e), note="")
