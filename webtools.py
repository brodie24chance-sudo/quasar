"""Web tools for agents: search (DuckDuckGo via the ddgs package) and read a page. These run in Moku itself, never in the
code sandbox, and they are the only part of Moku (besides downloads you start) that uses the internet. Page fetching
refuses addresses on your own PC or network, so an agent cannot be pointed at your local AI engine or your router."""
import ipaddress
import re
import socket
from html.parser import HTMLParser
from urllib.parse import urljoin, urlparse

import requests

UA = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Moku/1.0"}
MAX_BYTES = 1_500_000
SKIP_TAGS = {"script", "style", "nav", "header", "footer", "aside", "form", "svg", "noscript", "iframe", "button"}


def search(query, n=5):
    query = (query or "").strip()[:200]
    if not query:
        return "Error: web_search needs a query."
    try:
        from ddgs import DDGS
        rows = DDGS().text(query, max_results=max(1, min(int(n), 8)))
    except Exception as e:
        return f"Web search failed ({type(e).__name__}). The PC may be offline or the search service is busy."
    if not rows:
        return "No results."
    return "\n\n".join(f"{i}. {r.get('title', '').strip()}\n   {r.get('href', '')}\n   {(r.get('body') or '').strip()[:400]}"
                       for i, r in enumerate(rows, 1))


def _public(url):
    """Raise ValueError unless url is http(s) and every address it resolves to is a public internet address."""
    p = urlparse(url)
    if p.scheme not in ("http", "https") or not p.hostname:
        raise ValueError("only http and https links can be opened")
    if p.username or p.password:
        raise ValueError("links with a login in them are not opened")
    try:
        infos = socket.getaddrinfo(p.hostname, p.port or (443 if p.scheme == "https" else 80), type=socket.SOCK_STREAM)
    except socket.gaierror:
        raise ValueError("that address could not be found")
    for info in infos:
        ip = ipaddress.ip_address(info[4][0])
        if not ip.is_global or ip.is_multicast:
            raise ValueError("that address is on this PC or a private network, so it is not opened")


# every connection fetch() opens is checked at the moment it connects: the name was checked before, but it can resolve
# to a different address a moment later (DNS rebinding), so the address actually connected to must be public too
import threading as _threading
import urllib3.util.connection as _uconn
_guard = _threading.local()
_orig_create = _uconn.create_connection


def _guarded_create(address, *a, **k):
    sock = _orig_create(address, *a, **k)
    if getattr(_guard, "on", False):
        try:
            ip = ipaddress.ip_address(sock.getpeername()[0].split("%")[0])
        except Exception:
            sock.close()
            raise ValueError("could not check where that address leads, so it is not opened")
        if not ip.is_global or ip.is_multicast:
            sock.close()
            raise ValueError("that address is on this PC or a private network, so it is not opened")
    return sock


_uconn.create_connection = _guarded_create


class _Text(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.out, self.skip, self.title, self._in_title = [], 0, "", False

    def handle_starttag(self, tag, attrs):
        if tag in SKIP_TAGS:
            self.skip += 1
        elif tag == "title":
            self._in_title = True
        elif tag in ("p", "br", "div", "li", "tr", "h1", "h2", "h3", "h4", "pre", "section", "article"):
            self.out.append("\n")

    def handle_endtag(self, tag):
        if tag in SKIP_TAGS and self.skip:
            self.skip -= 1
        elif tag == "title":
            self._in_title = False

    def handle_data(self, d):
        if self._in_title:
            self.title += d
        elif not self.skip:
            self.out.append(d)


def fetch(url, limit=7000):
    url = (url or "").strip()
    r = None
    try:
        for _ in range(5):  # follow redirects by hand so every hop is checked
            _public(url)
            # a configured proxy connects for us (and may be on this PC), so the per-connection check only runs without one
            _guard.on = not requests.utils.get_environ_proxies(url)
            try:
                r = requests.get(url, headers=UA, timeout=(8, 15), stream=True, allow_redirects=False)
            finally:
                _guard.on = False
            if r.is_redirect or r.status_code in (301, 302, 303, 307, 308):
                url = urljoin(url, r.headers.get("Location", ""))
                r.close(); r = None
                continue
            break
        else:
            return "Error: too many redirects."
        if r.status_code >= 400:
            return f"Error: the page answered {r.status_code}."
        kind = (r.headers.get("Content-Type") or "").lower()
        if not any(k in kind for k in ("text/", "json", "xml")):
            return f"Error: that link is not a text page ({kind or 'unknown type'})."
        raw = b""
        for chunk in r.iter_content(65536):
            raw += chunk
            if len(raw) > MAX_BYTES:
                break
        text = raw.decode(r.encoding or "utf-8", errors="replace")
    except ValueError as e:
        return f"Error: {e}."
    except requests.RequestException as e:
        return f"Error: could not load the page ({type(e).__name__})."
    finally:
        if r is not None:
            r.close()  # never leave the connection open, whatever happened above
    if "html" in kind:
        p = _Text()
        try:
            p.feed(text)
        except Exception:
            pass
        body = re.sub(r"[ \t\r\f\v]+", " ", "".join(p.out))
        body = re.sub(r"\n\s*\n+", "\n\n", body).strip()
        text = (p.title.strip() + "\n\n" if p.title.strip() else "") + body
    # little or no text usually means the page builds itself with JavaScript: load it in the built-in browser instead
    if "html" in kind and RENDER and (len(text) < 600 or re.search(r"enable javascript|requires javascript|javascript is (disabled|required)", text, re.I)):
        try:
            rendered = RENDER(url)
            if rendered and len(rendered.strip()) > len(text):
                text = re.sub(r"\n\s*\n+", "\n\n", rendered).strip()
        except Exception:
            pass
    cut = len(text) > limit
    return text[:limit] + (f"\n... [cut: page has {len(text)} characters]" if cut else "")


# ---------- deeper search: search, then read the best pages and keep the parts that answer the question ----------
RENDER = None  # set by the app: a function(url) -> page text, using the built-in browser for pages that need JavaScript
SKIP_HOSTS = ("youtube.com", "youtu.be", "tiktok.com", "instagram.com", "facebook.com", "x.com", "twitter.com", "pinterest.")


def _rows(query, n):
    from ddgs import DDGS
    import time
    for attempt in range(2):  # the search service sometimes refuses a burst of searches; one calm retry usually works
        try:
            return DDGS().text(query, max_results=max(1, min(int(n), 10))) or []
        except Exception:
            if attempt:
                raise
            time.sleep(1.5)


def _excerpt(text, query, budget):
    """The paragraphs of a page that share the most words with the question, kept in page order."""
    words = {w for w in re.findall(r"[a-z0-9]{3,}", query.lower()) if w not in {"the", "and", "for", "what", "how", "why", "does", "with", "are", "you", "can"}}
    paras = [p.strip() for p in re.split(r"\n\s*\n|\n(?=[A-Z0-9#*-])", text) if len(p.strip()) > 40]
    if not paras:
        return text[:budget]
    scored = sorted(range(len(paras)), key=lambda i: -(sum(w in paras[i].lower() for w in words) + (0.5 if i < 3 else 0)))
    keep, used = set(), 0
    for i in scored:
        if used + len(paras[i]) > budget and keep:
            continue
        keep.add(i); used += len(paras[i]) + 2
        if used >= budget:
            break
    return "\n\n".join(paras[i][:budget] for i in sorted(keep))


def research(query, pages=3, per_page=1800):
    """Search, then open the top results at the same time and return what each says about the question."""
    query = (query or "").strip()[:200]
    if not query:
        return {"ok": False, "text": "Error: web_research needs a query.", "sources": []}
    try:
        rows = _rows(query, 8)
    except Exception as e:
        return {"ok": False, "text": f"Web search failed ({type(e).__name__}). The PC may be offline or the search service is busy.", "sources": []}
    if not rows:
        return {"ok": True, "text": "No results.", "sources": []}
    def skip(u):
        host = (urlparse(u).hostname or "").lower()
        return any(host == h or host.endswith("." + h) or (h.endswith(".") and (host.startswith(h) or ("." + h) in host)) for h in SKIP_HOSTS)
    picks = [r for r in rows if r.get("href") and not skip(r["href"])][:pages]
    from concurrent.futures import ThreadPoolExecutor
    with ThreadPoolExecutor(max_workers=max(1, len(picks))) as ex:
        bodies = dict(zip([r["href"] for r in picks], ex.map(lambda r: fetch(r["href"], limit=60000), picks)))
    out, sources = [], []
    for i, r in enumerate(rows[:6], 1):
        url, title = r.get("href", ""), (r.get("title") or "").strip()
        sources.append({"n": i, "title": title, "url": url})
        block = f"[{i}] {title}\n{url}\n{(r.get('body') or '').strip()[:300]}"
        body = bodies.get(url)
        if body and not body.startswith("Error:"):
            block += "\nFrom the page:\n" + _excerpt(body, query, per_page)
        out.append(block)
    return {"ok": True, "text": "\n\n".join(out), "sources": sources}
