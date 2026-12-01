"""MCP (Model Context Protocol) client: run tool servers the user added (stdio, JSON-RPC 2.0 one message per line),
list their tools and call them for agents. Servers are only ever started from the user's own settings, and every tool
call is approved in the chat first (unless the user ticked "always allow" for that server)."""
import json
import os
import shlex
import subprocess
import threading
import time

PROTOCOL = "2025-06-18"


class McpServer:
    def __init__(self, name, command, env=None, cwd=None):
        self.name, self.command, self.env, self.cwd = name, command, env or {}, cwd
        self.proc, self.tools, self.error, self.status = None, [], "", "stopped"
        self.lock, self.next_id, self.waiting, self.log = threading.Lock(), 1, {}, []
        self.wlock = threading.Lock()  # one message written at a time, or two threads can interleave a line

    def start(self, version="1.0"):
        self.stop()
        self.status, self.error, self.tools = "starting", "", []
        try:
            args = shlex.split(self.command, posix=False)
            args = [a[1:-1] if len(a) > 1 and a[0] == a[-1] == '"' else a for a in args]
            env = dict(os.environ, **{k: str(v) for k, v in self.env.items()})
            self.proc = subprocess.Popen(args, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                                         cwd=self.cwd or None, env=env, creationflags=0x08000000, bufsize=0)
        except Exception as e:
            self.status, self.error = "error", f"Could not start it: {e}"
            return False
        threading.Thread(target=self._read, daemon=True).start()
        threading.Thread(target=self._read_err, daemon=True).start()
        try:
            init = self.request("initialize", {"protocolVersion": PROTOCOL, "capabilities": {},
                                               "clientInfo": {"name": "Quasar", "version": version}}, timeout=30)
            if "error" in init:
                raise RuntimeError(init["error"].get("message", "initialize failed"))
            self.notify("notifications/initialized", {})
            res = self.request("tools/list", {}, timeout=30)
            if "error" in res:
                raise RuntimeError(res["error"].get("message", "tools/list failed"))
            self.tools = res.get("result", {}).get("tools", [])
            self.status = "ready"
            return True
        except Exception as e:
            self.status, self.error = "error", str(e) or "It did not answer."
            if self.log:
                self.error += " | " + " ".join(self.log[-3:])[:300]
            self.stop(keep_status=True)
            return False

    def _send(self, obj):
        if not self.proc or self.proc.poll() is not None:
            raise RuntimeError("The tool server is not running.")
        data = (json.dumps(obj) + "\n").encode("utf-8")
        with self.wlock:
            self.proc.stdin.write(data)
            self.proc.stdin.flush()

    def notify(self, method, params):
        self._send({"jsonrpc": "2.0", "method": method, "params": params})

    def request(self, method, params, timeout=60):
        with self.lock:
            rid = self.next_id; self.next_id += 1
            ev = threading.Event(); self.waiting[rid] = [ev, None]
        try:
            self._send({"jsonrpc": "2.0", "id": rid, "method": method, "params": params})
        except Exception:
            with self.lock:
                self.waiting.pop(rid, None)
            raise
        answered = ev.wait(timeout)
        with self.lock:
            slot = self.waiting.pop(rid, None)
        if not answered or not slot or slot[1] is None:
            raise RuntimeError(f"The tool server did not answer within {timeout} seconds.")
        return slot[1]

    def _release_all(self, why):
        """Wake every call still waiting, with an error, so nothing hangs until its timeout."""
        with self.lock:
            for slot in self.waiting.values():
                if slot[1] is None:
                    slot[1] = {"error": {"message": why}}
                slot[0].set()

    def _read(self):
        f = self.proc.stdout
        for line in iter(f.readline, b""):
            try:
                msg = json.loads(line.decode("utf-8", errors="replace"))
            except ValueError:
                continue
            if "id" in msg and ("result" in msg or "error" in msg):
                with self.lock:
                    slot = self.waiting.get(msg["id"])
                    if slot:
                        slot[1] = msg
                        slot[0].set()
            elif "id" in msg and "method" in msg:  # a request from the server (sampling, roots...): politely decline
                try:
                    self._send({"jsonrpc": "2.0", "id": msg["id"], "error": {"code": -32601, "message": "Not supported by Quasar"}})
                except Exception:
                    pass
        self._release_all("The tool server stopped.")
        if self.status == "ready":
            self.status, self.error = "error", "The tool server stopped."

    def _read_err(self):
        for line in iter(self.proc.stderr.readline, b""):
            self.log.append(line.decode("utf-8", errors="replace").strip())
            self.log = self.log[-20:]

    def call(self, tool, args, timeout=120):
        res = self.request("tools/call", {"name": tool, "arguments": args or {}}, timeout=timeout)
        if "error" in res:
            return False, "Error: " + res["error"].get("message", "the tool failed")
        r = res.get("result", {})
        parts = []
        for c in r.get("content", []):
            if c.get("type") == "text":
                parts.append(c.get("text", ""))
            elif c.get("type") == "resource":
                parts.append(str(c.get("resource", {}).get("text", ""))[:4000])
            else:
                parts.append(f"[{c.get('type')} content]")
        if not parts and "structuredContent" in r:
            parts.append(json.dumps(r["structuredContent"])[:6000])
        return not r.get("isError"), "\n".join(parts)

    def stop(self, keep_status=False):
        self._release_all("The tool server was stopped.")
        if self.proc:
            try:
                self.proc.kill()
            except Exception:
                pass
        self.proc = None
        if not keep_status:
            self.status = "stopped"


class McpManager:
    def __init__(self, config_path, version="1.0"):
        self.path, self.version, self.servers = config_path, version, {}
        self.cfg = self._load()

    def _load(self):
        try:
            with open(self.path, encoding="utf-8") as f:
                return json.load(f)
        except Exception:
            return {"servers": []}

    def _save(self):
        os.makedirs(os.path.dirname(self.path), exist_ok=True)
        with open(self.path, "w", encoding="utf-8") as f:
            json.dump(self.cfg, f, indent=2)

    def start_all(self):
        for s in self.cfg["servers"]:
            if s.get("enabled", True):
                threading.Thread(target=self.start, args=(s["name"],), daemon=True).start()

    def start(self, name):
        s = next((x for x in self.cfg["servers"] if x["name"] == name), None)
        if not s:
            return False
        srv = self.servers.get(name) or McpServer(name, s["command"], s.get("env"), s.get("cwd"))
        srv.command, srv.env, srv.cwd = s["command"], s.get("env") or {}, s.get("cwd")
        self.servers[name] = srv
        return srv.start(self.version)

    def add(self, name, command, trust=False):
        name = "".join(ch for ch in str(name) if ch.isalnum() or ch in "-_")[:30]
        if not name or not str(command).strip():
            return {"ok": False, "error": "Give it a short name and the command that starts it."}
        if any(x["name"] == name for x in self.cfg["servers"]):
            return {"ok": False, "error": "A tool server with that name already exists."}
        self.cfg["servers"].append({"name": name, "command": str(command).strip(), "enabled": True, "trust": bool(trust)})
        self._save()
        ok = self.start(name)
        srv = self.servers.get(name)
        return {"ok": ok, "error": "" if ok else (srv.error if srv else "Could not start it.")}

    def remove(self, name):
        srv = self.servers.pop(name, None)
        if srv:
            srv.stop()
        self.cfg["servers"] = [x for x in self.cfg["servers"] if x["name"] != name]
        self._save()
        return True

    def set_trust(self, name, trust):
        for x in self.cfg["servers"]:
            if x["name"] == name:
                x["trust"] = bool(trust)
        self._save()
        return True

    def listing(self):
        out = []
        for s in self.cfg["servers"]:
            srv = self.servers.get(s["name"])
            out.append({"name": s["name"], "command": s["command"], "trust": s.get("trust", False), "enabled": s.get("enabled", True),
                        "status": srv.status if srv else "stopped", "error": srv.error if srv else "",
                        "tools": [{"name": t.get("name"), "description": (t.get("description") or "")[:400],
                                   "params": list(((t.get("inputSchema") or {}).get("properties") or {}).keys())[:12],
                                   "schema": t.get("inputSchema") or {}} for t in (srv.tools if srv else [])]})
        return out

    def call(self, server, tool, args):
        srv = self.servers.get(server)
        if not srv or srv.status != "ready":
            return {"ok": False, "text": f"The tool server '{server}' is not running."}
        try:
            ok, text = srv.call(tool, args)
            return {"ok": ok, "text": text[:20000]}
        except Exception as e:
            return {"ok": False, "text": f"Error: {e}"}

    def stop_all(self):
        for srv in self.servers.values():
            srv.stop()
