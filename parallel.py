"""Fast model downloads: the file is cut into 16 MB pieces and several connections fetch pieces at the same time, each
writing straight to its place in one pre-sized file. One connection to a download server is usually capped well below what
the line can do; eight in parallel use the whole line. Pieces already finished are remembered in a small sidecar file, so
a pause, a crash or a restart carries on instead of starting over."""
import json
import math
import os
import shutil
import threading
import time
from collections import deque

import requests
from requests.adapters import HTTPAdapter

CHUNK = 16 * 1024 * 1024
MIN_PARALLEL = 64 * 1024 * 1024  # smaller files are not worth the setup
CONNECTIONS = 8


class Stop(Exception):
    pass


def _probe(session, url, headers):
    """Follow the redirects once and learn the real address, the size and whether byte ranges work."""
    with session.get(url, headers={**headers, "Range": "bytes=0-0"}, stream=True, timeout=30, allow_redirects=True) as r:
        if r.status_code in (401, 403):
            raise RuntimeError("This model needs a Hugging Face login (gated). Pick a different one.")
        if r.status_code == 404:
            raise RuntimeError("File not found on Hugging Face.")
        if r.status_code == 206:
            try:
                return r.url, int(r.headers.get("Content-Range", "").split("/")[-1]), True
            except ValueError:
                return r.url, 0, False
        r.raise_for_status()
        return r.url, int(r.headers.get("Content-Length", 0) or 0), False


def download(url, part, headers, cancelled, on_progress, connections=CONNECTIONS):
    """Returns True when the file is complete at `part`, False when the server cannot do ranges (the caller then uses a
    single stream), and raises RuntimeError on a real failure. Stops quietly (returns None) when cancelled."""
    session = requests.Session()
    adapter = HTTPAdapter(pool_connections=connections, pool_maxsize=connections * 2, max_retries=0)
    session.mount("https://", adapter)
    session.mount("http://", adapter)
    headers = {**headers, "Accept-Encoding": "identity"}
    final, total, ranges_ok = _probe(session, url, headers)
    if not ranges_ok or total < MIN_PARALLEL:
        return False
    n = math.ceil(total / CHUNK)
    meta_path = part + ".json"
    done = set()
    try:
        with open(meta_path, encoding="utf-8") as f:
            m = json.load(f)
        if m.get("total") == total and m.get("chunk") == CHUNK:
            done = {i for i in m.get("done", []) if 0 <= i < n}
    except (OSError, ValueError):
        if os.path.exists(part) and os.path.getsize(part) < total:  # a half file from the old single-stream download
            done = set(range(os.path.getsize(part) // CHUNK))
    free = shutil.disk_usage(os.path.dirname(part)).free
    existing = os.path.getsize(part) if os.path.exists(part) else 0
    if total - existing > free - 200 * 1024 * 1024:
        raise RuntimeError(f"Not enough disk space. Need {(total - existing) / 1e9:.1f} GB, free {free / 1e9:.1f} GB.")

    def save_meta():
        tmp = meta_path + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump({"total": total, "chunk": CHUNK, "done": sorted(done)}, f)
        os.replace(tmp, meta_path)

    save_meta()
    if not os.path.exists(part):
        open(part, "wb").close()
    with open(part, "r+b") as f:
        if os.path.getsize(part) != total:
            f.truncate(total)

    lock = threading.Lock()
    queue = deque(i for i in range(n) if i not in done)
    inflight = {}
    problems = []
    live = [final]

    def fresh_url():
        with lock:
            try:
                live[0] = _probe(session, url, headers)[0]  # the signed address expires after a while
            except Exception:
                pass

    def worker():
        out = open(part, "r+b")
        try:
            while True:
                with lock:
                    if cancelled() or problems or not queue:
                        return
                    i = queue.popleft()
                start, end = i * CHUNK, min(total, (i + 1) * CHUNK) - 1
                got, attempt = 0, 0
                while start + got <= end:
                    if cancelled():
                        with lock:
                            queue.appendleft(i)
                            inflight.pop(i, None)
                        return
                    try:
                        with session.get(live[0], headers={**headers, "Range": f"bytes={start + got}-{end}"}, stream=True,
                                         timeout=(15, 45)) as r:
                            if r.status_code in (401, 403):
                                raise Stop("expired")
                            if r.status_code != 206:
                                raise OSError(f"HTTP {r.status_code}")
                            out.seek(start + got)
                            for buf in r.iter_content(1024 * 1024):
                                if cancelled():
                                    raise KeyboardInterrupt
                                out.write(buf)
                                got += len(buf)
                                inflight[i] = got
                        attempt = 0
                    except KeyboardInterrupt:
                        with lock:
                            queue.appendleft(i)
                            inflight.pop(i, None)
                        return
                    except Exception as e:
                        attempt += 1
                        if attempt > 6:
                            with lock:
                                problems.append(f"Download keeps failing ({type(e).__name__}). Try again later; it will resume.")
                            return
                        if isinstance(e, Stop):
                            fresh_url()
                        time.sleep(min(8, 2 ** attempt))
                with lock:
                    done.add(i)
                    inflight.pop(i, None)
        finally:
            out.close()

    threads = [threading.Thread(target=worker, daemon=True) for _ in range(min(connections, max(1, len(queue))))]
    for t in threads:
        t.start()
    last_save = time.time()
    while any(t.is_alive() for t in threads):
        with lock:
            cur = sum(min(total, (i + 1) * CHUNK) - i * CHUNK for i in done) + sum(inflight.values())
        on_progress(min(cur, total), total)
        if time.time() - last_save > 3:
            with lock:
                save_meta()
            last_save = time.time()
        time.sleep(0.25)
    for t in threads:
        t.join()
    with lock:
        save_meta()
    if problems:
        raise RuntimeError(problems[0])
    if cancelled():
        return None
    if len(done) != n:
        raise RuntimeError("The download did not finish. Try again; it will resume.")
    with open(part, "rb") as f:
        if f.read(4) != b"GGUF":
            os.remove(part)
            os.remove(meta_path)
            raise RuntimeError("The downloaded file is not a model file. Try the download again.")
    try:
        os.remove(meta_path)
    except OSError:
        pass
    on_progress(total, total)
    return True

