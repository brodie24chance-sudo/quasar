"""Reads the text out of files for the File Helper agent: plain text and code, PDF, Word (.docx), Excel (.xlsx),
PowerPoint (.pptx), CSV, HTML and RTF. Nothing is run or opened by another program, nothing leaves the PC.
Office files are zips of XML, read with the standard library; PDFs use pypdf (pure Python)."""
import csv
import io
import os
import re
import time
import zipfile
from xml.etree import ElementTree as ET

try:
    import pypdf
except Exception:  # the app still works without it; PDFs then say they cannot be read
    pypdf = None

TEXT_EXT = {".txt", ".md", ".markdown", ".log", ".json", ".jsonl", ".xml", ".yaml", ".yml", ".toml", ".ini", ".cfg", ".conf", ".env",
            ".py", ".pyw", ".js", ".mjs", ".ts", ".tsx", ".jsx", ".html", ".htm", ".css", ".scss", ".c", ".h", ".cpp", ".hpp", ".cc", ".cs",
            ".java", ".kt", ".go", ".rs", ".rb", ".php", ".lua", ".luau", ".sh", ".bat", ".cmd", ".ps1", ".sql", ".r", ".swift", ".vue",
            ".csv", ".tsv", ".srt", ".vtt", ".tex", ".rst", ".gitignore", ".gradle", ".properties", ".rtf", ".svg"}
DOC_EXT = {".pdf", ".docx", ".xlsx", ".xlsm", ".pptx"}
IMAGE_EXT = {".png", ".jpg", ".jpeg", ".gif", ".bmp", ".webp", ".tif", ".tiff", ".ico", ".heic"}
MAX_DOC_BYTES = 60 * 1024 * 1024     # bigger than this is not opened
MAX_TEXT_BYTES = 12 * 1024 * 1024
MAX_CHARS = 3_000_000                # what is kept of any one file
MEMBER_CAP = 40 * 1024 * 1024        # most bytes read from one part of an Office zip (zip-bomb guard)
_cache = {}


def kind_of(path):
    ext = os.path.splitext(path)[1].lower()
    if ext in DOC_EXT:
        return "doc"
    if ext in IMAGE_EXT:
        return "image"
    if ext in TEXT_EXT or ext == "":
        return "text"
    return "other"


def _decode(raw):
    for enc in ("utf-8-sig", "utf-16", "cp1252"):
        try:
            return raw.decode(enc)
        except (UnicodeDecodeError, UnicodeError):
            continue
    return raw.decode("utf-8", errors="replace")


def _member(z, name):
    info = z.getinfo(name)
    if info.file_size > MEMBER_CAP:
        raise ValueError("a part of this file is too large to read safely")
    with z.open(info) as f:
        return f.read(MEMBER_CAP + 1)


def _strip_tags(s):
    s = re.sub(r"(?is)<(script|style)[^>]*>.*?</\1>", " ", s)
    s = re.sub(r"(?s)<br\s*/?>|</p>|</div>|</li>|</tr>|</h\d>", "\n", s)
    s = re.sub(r"(?s)<[^>]+>", " ", s)
    import html
    return re.sub(r"[ \t]+", " ", html.unescape(s)).strip()


def _rtf(s):
    s = re.sub(r"\\par[d]?", "\n", s)
    s = re.sub(r"\\'([0-9a-f]{2})", lambda m: bytes.fromhex(m.group(1)).decode("cp1252", "replace"), s)
    s = re.sub(r"\\[a-zA-Z]+-?\d* ?|[{}]", "", s)
    return s.strip()


def _pdf(path):
    if pypdf is None:
        return None, "Reading PDFs is not available in this build of Moku."
    try:
        r = pypdf.PdfReader(path)
        if r.is_encrypted:
            try:
                if not r.decrypt(""):
                    return None, "This PDF is password protected."
            except Exception:
                return None, "This PDF is password protected."
        n, out, got = len(r.pages), [], 0
        for i, page in enumerate(r.pages[:400]):
            try:
                t = (page.extract_text() or "").strip()
            except Exception:
                t = ""
            got += len(t)
            out.append(f"--- page {i + 1} of {n} ---\n{t}")
            if sum(len(x) for x in out) > MAX_CHARS:
                break
        text = "\n\n".join(out)
        if got < 3 * min(n, 400):
            # a scan: read the page pictures with Windows' built-in text recognition
            try:
                import ocr
                scanned = ocr.ocr_scanned_pdf(path)
            except Exception:
                scanned = ""
            if scanned.replace("---", "").strip():
                return "[this PDF is a scan: its text was read with text recognition and may contain small mistakes]\n\n" + scanned, ""
            text += "\n\n[note: this PDF has little or no selectable text and its pages could not be read as text.]"
        return text, ""
    except Exception as e:
        return None, f"Could not read this PDF ({type(e).__name__})."


W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"


def _docx(path):
    try:
        with zipfile.ZipFile(path) as z:
            root = ET.fromstring(_member(z, "word/document.xml"))
    except KeyError:
        return None, "This does not look like a Word document."
    except (zipfile.BadZipFile, ET.ParseError, ValueError) as e:
        return None, f"Could not read this Word file ({e})."
    lines = []

    def para(p):
        parts = []
        for el in p.iter():
            if el.tag == W + "t" and el.text:
                parts.append(el.text)
            elif el.tag == W + "tab":
                parts.append("\t")
            elif el.tag in (W + "br", W + "cr"):
                parts.append("\n")
        return "".join(parts)

    body = root.find(W + "body")
    for el in (body if body is not None else []):
        if el.tag == W + "p":
            t = para(el)
            style = el.find(f"{W}pPr/{W}pStyle")
            if style is not None and str(style.get(W + "val", "")).lower().startswith("heading") and t.strip():
                t = "# " + t
            lines.append(t)
        elif el.tag == W + "tbl":
            for tr in el.iter(W + "tr"):
                lines.append(" | ".join(" ".join(para(p) for p in tc.iter(W + "p")).strip() for tc in tr.findall(W + "tc")))
            lines.append("")
    return "\n".join(lines).strip(), ""


S = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"


def _col(ref):
    n = 0
    for ch in re.match(r"[A-Z]+", ref or "A").group(0):
        n = n * 26 + ord(ch) - 64
    return n


def _xlsx(path):
    try:
        with zipfile.ZipFile(path) as z:
            names = z.namelist()
            shared = []
            if "xl/sharedStrings.xml" in names:
                for si in ET.fromstring(_member(z, "xl/sharedStrings.xml")).iter(S + "si"):
                    shared.append("".join(t.text or "" for t in si.iter(S + "t")))
            sheet_names = []
            if "xl/workbook.xml" in names:
                sheet_names = [s.get("name", "") for s in ET.fromstring(_member(z, "xl/workbook.xml")).iter(S + "sheet")]
            sheets = sorted((n for n in names if re.match(r"xl/worksheets/sheet\d+\.xml$", n)), key=lambda n: int(re.search(r"(\d+)\.xml", n).group(1)))
            out = []
            for si, name in enumerate(sheets):
                title = sheet_names[si] if si < len(sheet_names) else f"Sheet {si + 1}"
                out.append(f"=== {title} ===")
                rows = 0
                for row in ET.fromstring(_member(z, name)).iter(S + "row"):
                    cells, last = [], 0
                    for c in row.findall(S + "c"):
                        idx = _col(c.get("r", ""))
                        if idx > 60:
                            break
                        cells.extend([""] * max(0, idx - last - 1)); last = idx
                        t, v = c.get("t"), c.find(S + "v")
                        if t == "s" and v is not None and v.text and v.text.isdigit() and int(v.text) < len(shared):
                            val = shared[int(v.text)]
                        elif t == "inlineStr":
                            val = "".join(x.text or "" for x in c.iter(S + "t"))
                        else:
                            val = v.text if v is not None and v.text else ""
                        cells.append(val)
                    if any(cells):
                        out.append(" | ".join(cells))
                    rows += 1
                    if rows >= 1000:
                        out.append("[... more rows not shown]"); break
            return "\n".join(out).strip(), ""
    except (zipfile.BadZipFile, ET.ParseError, KeyError, ValueError) as e:
        return None, f"Could not read this Excel file ({e})."


A = "{http://schemas.openxmlformats.org/drawingml/2006/main}"


def _pptx(path):
    try:
        with zipfile.ZipFile(path) as z:
            slides = sorted((n for n in z.namelist() if re.match(r"ppt/slides/slide\d+\.xml$", n)), key=lambda n: int(re.search(r"(\d+)\.xml", n).group(1)))
            out = []
            for i, n in enumerate(slides, 1):
                root = ET.fromstring(_member(z, n))
                paras = ["".join(t.text or "" for t in p.iter(A + "t")) for p in root.iter(A + "p")]
                out.append(f"--- slide {i} ---\n" + "\n".join(p for p in paras if p.strip()))
            return "\n\n".join(out).strip(), ""
    except (zipfile.BadZipFile, ET.ParseError, ValueError) as e:
        return None, f"Could not read this PowerPoint file ({e})."


def extract(path):
    """Return {ok, text, kind} or {ok: False, error}. The result is cached by file time so repeat reads are fast."""
    try:
        st = os.stat(path)
    except OSError:
        return {"ok": False, "error": "That file cannot be opened."}
    key = (path, st.st_mtime_ns, st.st_size)
    if key in _cache:
        return _cache[key]
    k, ext = kind_of(path), os.path.splitext(path)[1].lower()
    if k == "image":
        try:  # pictures of text (screenshots, photos of worksheets): read them with Windows' text recognition
            import ocr
            t = ocr.ocr_image(path) if os.path.getsize(path) < 40 * 1024 * 1024 else ""
        except Exception:
            t = ""
        res = ({"ok": True, "text": "[text read from the picture with text recognition]\n\n" + t, "kind": ext[1:]} if t.strip()
               else {"ok": False, "error": "That picture has no readable text. Attach it with the + button in the chat to have Quasar look at it."})
    elif k == "other":
        res = {"ok": False, "error": f"Moku cannot read {ext or 'this'} files as text."}
    elif k == "doc":
        if st.st_size > MAX_DOC_BYTES:
            res = {"ok": False, "error": "That file is too large to read (over 60 MB)."}
        else:
            fn = {".pdf": _pdf, ".docx": _docx, ".xlsx": _xlsx, ".xlsm": _xlsx, ".pptx": _pptx}[ext]
            text, err = fn(path)
            res = {"ok": False, "error": err} if text is None else {"ok": True, "text": text[:MAX_CHARS], "kind": ext[1:]}
    else:
        if st.st_size > MAX_TEXT_BYTES:
            res = {"ok": False, "error": "That file is too large to read (over 12 MB)."}
        else:
            with open(path, "rb") as f:
                raw = f.read(MAX_TEXT_BYTES)
            if b"\0" in raw[:4000] and not raw[:2] in (b"\xff\xfe", b"\xfe\xff"):
                res = {"ok": False, "error": "That is a binary file, not text."}
            else:
                text = _decode(raw)
                if ext in (".html", ".htm"):
                    text = _strip_tags(text)
                elif ext == ".rtf":
                    text = _rtf(text)
                res = {"ok": True, "text": text[:MAX_CHARS], "kind": ext[1:] or "text"}
    if len(_cache) > 40:
        _cache.clear()
    _cache[key] = res
    return res


SKIP_DIRS = {".git", "node_modules", "__pycache__", ".venv", "venv", ".idea", ".vs", "$RECYCLE.BIN", "System Volume Information"}
CHUNK = 8 * 1024 * 1024


def human(n):
    n = float(n)
    for u in ("bytes", "KB", "MB", "GB", "TB"):
        if n < 1024 or u == "TB":
            return f"{n:.0f} {u}" if u == "bytes" else f"{n:.1f} {u}"
        n /= 1024


def scan(root, deadline=None):
    """Walk a folder with scandir (cheap even for millions of files), yielding (path, size, mtime, is_dir).
    Stops quietly at the deadline; the caller checks the time to say the result is partial."""
    stack = [root]
    while stack:
        d = stack.pop()
        try:
            it = os.scandir(d)
        except OSError:
            continue
        with it:
            for e in it:
                if deadline and time.time() > deadline:
                    return
                try:
                    if e.is_dir(follow_symlinks=False):
                        if e.name in SKIP_DIRS or e.name.startswith("."):
                            continue
                        stack.append(e.path)
                        yield e.path, 0, 0, True
                    elif e.is_file(follow_symlinks=False):
                        st = e.stat(follow_symlinks=False)
                        yield e.path, st.st_size, st.st_mtime, False
                except OSError:
                    continue


def read_window(path, offset=0, limit=6000):
    """Read part of a plain text file of ANY size by seeking, never loading the rest.
    offset >= 0 counts bytes from the start; a negative offset reads that many bytes back from the END (handy for logs)."""
    size = os.path.getsize(path)
    limit = max(200, min(int(limit or 6000), 200_000))
    with open(path, "rb") as f:
        head = f.read(4000)
        if b"\0" in head or head[:2] in (b"\xff\xfe", b"\xfe\xff"):
            return {"ok": False, "error": "That is a binary file (or UTF-16 text), not plain text. Use file_info to see what it is."}
        off = int(offset)
        start = max(0, size + off) if off < 0 else min(off, size)
        f.seek(start)
        raw = f.read(limit)
    text = raw.decode("utf-8", errors="replace")
    if start > 0:
        text = text.lstrip("�")  # we may have landed in the middle of a character
    end = start + len(raw)
    note = f"[bytes {start:,} to {end:,} of {size:,}]"
    if end < size:
        note += f" [more: call read_file again with offset={end}]"
    return {"ok": True, "text": text, "size": size, "start": start, "end": end, "note": note}


MAGIC = [(b"%PDF", "PDF document"), (b"PK\x03\x04", "zip-based file (zip, Office document, jar, apk...)"), (b"\x89PNG", "PNG picture"),
         (b"\xff\xd8\xff", "JPEG picture"), (b"GIF8", "GIF picture"), (b"MZ", "Windows program or library"), (b"\x1f\x8b", "gzip compressed"),
         (b"7z\xbc\xaf", "7-Zip archive"), (b"Rar!", "RAR archive"), (b"SQLite format 3", "SQLite database"), (b"\x7fELF", "Linux program"),
         (b"RIFF", "RIFF media (wav, avi, webp)"), (b"ID3", "MP3 audio"), (b"GGUF", "GGUF AI model"), (b"OggS", "Ogg media")]


def file_info(path):
    """What a file is: size, type (judged by its first bytes, not just its name), age, and for text a peek at both ends."""
    st = os.stat(path)
    with open(path, "rb") as f:
        head = f.read(4096)
    kind = next((n for m, n in MAGIC if head.startswith(m)), None)
    if kind is None and head[4:8] == b"ftyp":
        kind = "MP4/MOV video"
    text_like = bool(head) and b"\0" not in head
    lines = [f"File: {os.path.basename(path)}", f"Size: {human(st.st_size)} ({st.st_size:,} bytes)",
             "Modified: " + time.strftime("%Y-%m-%d %H:%M", time.localtime(st.st_mtime)),
             "Type: " + (kind or ("plain text" if text_like else "binary data (unknown format)")) + f" ({os.path.splitext(path)[1].lower() or 'no extension'})"]
    if text_like and not kind:
        with open(path, "rb") as f:
            sample = f.read(min(st.st_size, CHUNK))
        nl = sample.count(b"\n")
        if st.st_size <= len(sample):
            lines.append(f"Lines: {nl + 1:,}")
        elif nl:
            lines.append(f"Lines: about {int(nl * st.st_size / len(sample)):,} (estimated from the first {human(len(sample))})")
        first = read_window(path, 0, 400)
        lines += ["", "Start of the file:", first.get("text", "").rstrip()]
        if st.st_size > 800:
            last = read_window(path, -400, 400)
            lines += ["", "End of the file:", last.get("text", "").rstrip()]
    return "\n".join(lines)


def _search_big(path, rel, q, hits, deadline, per_file=6, start=0):
    """Search a large text file as a stream, 8 MB at a time, so a 200 GB file never sits in memory.
    Reports byte offsets (read_file can jump straight there). Returns (bytes_scanned, finished)."""
    qb = q.encode("utf-8").lower()
    keep = max(len(qb) - 1, 0)
    scanned, found, pos, carry = 0, 0, start, b""
    with open(path, "rb") as f:
        f.seek(start)
        while True:
            if time.time() > deadline:
                return scanned, False, pos
            buf = f.read(CHUNK)
            if not buf:
                return scanned, True, pos
            data = carry + buf
            low = data.lower()
            base = pos - len(carry)
            i = low.find(qb)
            while i != -1:
                a, b = max(0, i - 70), min(len(data), i + len(qb) + 90)
                snip = data[a:b].decode("utf-8", "replace").replace("\r", " ").replace("\n", " ").strip()
                hits.append(f"{rel} @byte {base + i:,}: {snip}")
                found += 1
                if found >= per_file or len(hits) >= 60:
                    return scanned + len(buf), True, pos + len(buf)
                i = low.find(qb, i + len(qb))
            scanned += len(buf)
            pos += len(buf)
            carry = data[-keep:] if keep else b""


def search(root, query, max_hits=40, seconds=20, start=0):
    """Case-insensitive search through every readable file under root (a folder or one file), of any size.
    Small files by line, big files as a stream. Stops at the time limit and says so."""
    q = (query or "").strip()
    if not q:
        return "Error: find_in_files needs a search word."
    deadline = time.time() + seconds
    hits, scanned_files, scanned_bytes, partial, resume = [], 0, 0, False, None
    single = os.path.isfile(root)
    items = [(root, os.path.getsize(root), 0, False)] if single else scan(root, deadline)
    base = os.path.dirname(root) if single else root
    for p, size, _m, isdir in items:
        if isdir:
            continue
        if time.time() > deadline or len(hits) >= max_hits:
            partial = True
            break
        k, rel = kind_of(p), os.path.relpath(p, base)
        try:
            if k == "text" and os.path.splitext(p)[1].lower() not in (".html", ".htm", ".rtf"):
                with open(p, "rb") as f:
                    head = f.read(4000)
                if b"\0" in head or head[:2] in (b"\xff\xfe", b"\xfe\xff"):
                    continue
                if size > 2_000_000:
                    sc, done, reached = _search_big(p, rel, q, hits, deadline, start=start if single else 0)
                    scanned_bytes += sc
                    scanned_files += 1
                    if not done:
                        partial = True
                        resume = (rel, reached)
                        break
                    continue
            elif k == "doc":
                if size > MAX_DOC_BYTES:
                    continue
            else:
                continue
            r = extract(p)
            scanned_files += 1
            scanned_bytes += size
            if not r.get("ok"):
                continue
            ql = q.lower()
            for i, line in enumerate(r["text"].splitlines(), 1):
                if ql in line.lower():
                    hits.append(f"{rel}:{i}: {line.strip()[:170]}")
                    if len(hits) >= max_hits:
                        break
        except OSError:
            continue
    line = f"{len(hits)} match(es) for '{query}' in {scanned_files} files ({human(scanned_bytes)} read)"
    if partial or len(hits) >= max_hits:
        line += " - stopped early (time or match limit), so there may be more. Search a smaller folder or one file with the path argument."
    if resume:
        line += f" To keep going, call find_in_files again with the same query, path=\"{resume[0]}\" and start={resume[1]} (it scanned up to byte {resume[1]:,})."
    return line + ("\n" + "\n".join(hits) if hits else "")


def overview(root, seconds=25):
    """A summary of a folder of any size: counts, sizes, file types, biggest and newest files, the top of the tree.
    Uses a time limit instead of a file limit and keeps only small running tallies, so a 200 GB / million-file
    folder costs almost no memory. If time runs out it says so and reports what it saw."""
    import heapq
    t0, deadline = time.time(), time.time() + seconds
    exts, n_files, n_dirs, total = {}, 0, 0, 0
    big, new = [], []
    for p, size, m, isdir in scan(root, deadline):
        if isdir:
            n_dirs += 1
            continue
        n_files += 1
        total += size
        e = os.path.splitext(p)[1].lower() or "(none)"
        c, sz = exts.get(e, (0, 0))
        exts[e] = (c + 1, sz + size)
        if len(big) < 10:
            heapq.heappush(big, (size, p))
        elif size > big[0][0]:
            heapq.heapreplace(big, (size, p))
        if len(new) < 6:
            heapq.heappush(new, (m, p))
        elif m > new[0][0]:
            heapq.heapreplace(new, (m, p))
    partial = time.time() > deadline
    name = os.path.basename(root.rstrip("\\/")) or root
    out = [f"Folder: {name}",
           f"{n_files:,} files in {n_dirs:,} sub-folders, {human(total)} in total" +
           (f" (PARTIAL: stopped after {seconds}s, the folder is bigger than this)" if partial else f" (scanned in {time.time() - t0:.1f}s)"),
           "", "File types (most files first):"]
    for e, (c, sz) in sorted(exts.items(), key=lambda kv: -kv[1][0])[:12]:
        out.append(f"  {e}: {c:,} files, {human(sz)}")
    out += ["", "Biggest files:"] + [f"  {os.path.relpath(p, root)} ({human(sz)})" for sz, p in sorted(big, reverse=True)[:8]]
    out += ["", "Most recently changed:"] + [f"  {os.path.relpath(p, root)} ({time.strftime('%Y-%m-%d', time.localtime(m))})" for m, p in sorted(new, reverse=True)]
    out += ["", "Top of the tree:"]
    try:
        top = sorted(os.scandir(root), key=lambda e: (not e.is_dir(), e.name.lower()))
    except OSError:
        top = []
    for e in top[:40]:
        out.append(f"  {e.name}/" if e.is_dir() else f"  {e.name}")
    if len(top) > 40:
        out.append(f"  ... and {len(top) - 40:,} more")
    return "\n".join(out)
