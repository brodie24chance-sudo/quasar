"""Local knowledge base for Moku: reads code/text files, splits them into chunks, and finds the
chunks most relevant to a question (BM25 keyword ranking). No internet, no extra dependencies."""
import json
import math
import os
import re
import threading
import time
from collections import Counter

TEXT_EXT = {
    ".py", ".js", ".ts", ".tsx", ".jsx", ".lua", ".luau", ".c", ".h", ".cpp", ".hpp", ".cs", ".java", ".go", ".rs",
    ".rb", ".php", ".swift", ".kt", ".sql", ".sh", ".ps1", ".bat", ".html", ".css", ".scss", ".json", ".yaml", ".yml",
    ".toml", ".ini", ".cfg", ".xml", ".md", ".txt", ".rst", ".csv", ".gd", ".dart", ".r", ".m", ".vue", ".svelte",
}
SKIP_DIRS = {".git", "node_modules", "venv", ".venv", "dist", "build", "__pycache__", ".idea", ".vscode", "target",
             "bin", "obj", ".next", ".cache"}
MAX_FILE = 512 * 1024
MAX_FILES = 3000
MAX_CHUNKS = 6000
WINDOW, STEP, MAX_CHARS = 40, 32, 2400
_WORD = re.compile(r"[A-Za-z_][A-Za-z0-9_]*|\d+")
_PART = re.compile(r"[A-Z]?[a-z]+|[A-Z]+(?![a-z])|\d+")
STOP = {"the", "a", "an", "and", "or", "of", "to", "in", "is", "it", "for", "on", "with", "this", "that", "be", "as",
        "at", "by", "are", "was", "how", "what", "do", "does", "can", "my", "me", "you", "your", "i"}


def tokens(text):
    out = []
    for w in _WORD.findall(text):
        lw = w.lower()
        if len(lw) > 1 and lw not in STOP:
            out.append(lw)
        parts = _PART.findall(w.replace("_", " "))
        if len(parts) > 1:
            out.extend(p.lower() for p in parts if len(p) > 1 and p.lower() not in STOP)
    return out


def chunk_text(text):
    lines = text.splitlines()
    i = 0
    while i < len(lines):
        body = "\n".join(lines[i:i + WINDOW]).strip("\n")
        if body.strip():
            yield i + 1, body[:MAX_CHARS]
        if i + WINDOW >= len(lines):
            break
        i += STEP


def read_text(path):
    try:
        if os.path.getsize(path) > MAX_FILE:
            return None
        with open(path, "rb") as f:
            raw = f.read()
        if b"\0" in raw[:4000]:
            return None
        return raw.decode("utf-8", errors="ignore")
    except OSError:
        return None


class KnowledgeBase:
    def __init__(self, data_dir):
        self.file = os.path.join(data_dir, "knowledge.json")
        self.lock = threading.Lock()
        self.sources = []
        self._index = None
        try:
            with open(self.file, "r", encoding="utf-8") as f:
                self.sources = json.load(f).get("sources", [])
        except Exception:
            self.sources = []

    # ------------------------------------------------------------ storage
    def _save(self):
        tmp = self.file + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump({"sources": self.sources}, f, ensure_ascii=False)
        os.replace(tmp, self.file)
        self._index = None

    def summary(self):
        out = []
        for s in self.sources:
            out.append({"id": s["id"], "name": s["name"], "kind": s["kind"], "path": s.get("path", ""),
                        "enabled": s.get("enabled", True), "files": s.get("files", 0), "chunks": len(s["chunks"]),
                        "chars": sum(len(c["t"]) for c in s["chunks"]), "skipped": s.get("skipped", 0),
                        "added": s.get("added", 0)})
        return out

    # ------------------------------------------------------------ ingest
    def _collect(self, paths):
        files, skipped = [], 0
        for p in paths:
            if os.path.isdir(p):
                for root, dirs, names in os.walk(p):
                    dirs[:] = [d for d in dirs if d not in SKIP_DIRS and not d.startswith(".")]
                    for n in sorted(names):
                        if os.path.splitext(n)[1].lower() in TEXT_EXT:
                            files.append((os.path.join(root, n), os.path.relpath(os.path.join(root, n), p)))
                        else:
                            skipped += 1
            elif os.path.isfile(p):
                files.append((p, os.path.basename(p)))
        return files[:MAX_FILES], skipped + max(0, len(files) - MAX_FILES)

    def _build_source(self, name, kind, paths, text=None):
        chunks, nfiles, skipped = [], 0, 0
        if text is not None:
            chunks = [{"f": name, "l": line, "t": body} for line, body in chunk_text(text)]
            nfiles = 1
        else:
            files, skipped = self._collect(paths)
            for full, rel in files:
                body = read_text(full)
                if body is None or not body.strip():
                    skipped += 1
                    continue
                nfiles += 1
                rel = rel.replace("\\", "/")
                for line, part in chunk_text(body):
                    chunks.append({"f": rel, "l": line, "t": part})
                    if len(chunks) >= MAX_CHUNKS:
                        break
                if len(chunks) >= MAX_CHUNKS:
                    break
        return {"name": name, "kind": kind, "paths": paths, "path": paths[0] if paths else "", "enabled": True,
                "files": nfiles, "skipped": skipped, "chunks": chunks, "added": int(time.time())}

    def add(self, name, kind, paths=None, text=None):
        src = self._build_source(name, kind, paths or [], text)
        if not src["chunks"]:
            return {"ok": False, "error": "Nothing readable found. Supported: code and text files under 512 KB."}
        with self.lock:
            src["id"] = "s%x" % int(time.time() * 1000)
            self.sources.append(src)
            self._save()
        return {"ok": True, "files": src["files"], "chunks": len(src["chunks"])}

    def resync(self, sid):
        with self.lock:
            for i, s in enumerate(self.sources):
                if s["id"] == sid:
                    if s["kind"] == "text":
                        return {"ok": False, "error": "Pasted text has nothing to re-read."}
                    new = self._build_source(s["name"], s["kind"], s.get("paths", []))
                    if not new["chunks"]:
                        return {"ok": False, "error": "The original files could not be found."}
                    new["id"], new["enabled"] = sid, s.get("enabled", True)
                    self.sources[i] = new
                    self._save()
                    return {"ok": True, "files": new["files"], "chunks": len(new["chunks"])}
        return {"ok": False, "error": "Source not found."}

    def remove(self, sid):
        with self.lock:
            self.sources = [s for s in self.sources if s["id"] != sid]
            self._save()
        return {"ok": True}

    def toggle(self, sid, on):
        with self.lock:
            for s in self.sources:
                if s["id"] == sid:
                    s["enabled"] = bool(on)
            self._save()
        return {"ok": True}

    # ------------------------------------------------------------ search
    def _ensure_index(self):
        if self._index is not None:
            return self._index
        docs, df = [], Counter()
        for s in self.sources:
            if not s.get("enabled", True):
                continue
            for c in s["chunks"]:
                tf = Counter(tokens(c["f"] + " " + c["t"]))
                docs.append((s["name"], c, tf, sum(tf.values())))
                df.update(tf.keys())
        avg = (sum(d[3] for d in docs) / len(docs)) if docs else 1
        self._index = (docs, df, avg)
        return self._index

    def search(self, query, k=4):
        with self.lock:
            docs, df, avg = self._ensure_index()
        q = list(dict.fromkeys(tokens(query)))
        if not docs or not q:
            return []
        n, k1, b, scored = len(docs), 1.5, 0.75, []
        idf = {t: math.log(1 + (n - df[t] + 0.5) / (df[t] + 0.5)) for t in q if t in df}
        if not idf:
            return []
        for name, c, tf, length in docs:
            score = 0.0
            for t, w in idf.items():
                f = tf.get(t)
                if f:
                    score += w * f * (k1 + 1) / (f + k1 * (1 - b + b * length / avg))
            if score > 0:
                scored.append((score, name, c, sum(1 for t in idf if t in tf)))
        # relevance floor: enough of the question's words must match, and the score must be meaningful,
        # so chat that merely shares a common word with a file does not drag code into the answer
        need = 1 if len(idf) <= 2 else 2 if len(idf) <= 5 else max(2, int(len(idf) * 0.35 + 0.5))
        scored = [x for x in scored if x[3] >= need and x[0] >= 2.5]
        scored.sort(key=lambda x: -x[0])
        top = scored[:max(1, min(int(k), 12))]
        best = top[0][0] if top else 1
        return [{"source": name, "file": c["f"], "line": c["l"], "text": c["t"], "score": round(s, 2),
                 "rel": round(s / best, 3), "matched": m, "terms": len(idf)} for s, name, c, m in top]
