"""Local accounts for Moku. Everything stays on this PC: there is no server.

Each account gets its own folder (chats, settings, training). Passwords are never stored, only a salted
PBKDF2 hash. This is a lock for separating people who share a PC, not encryption of the chat files.
"""
import hashlib
import hmac
import json
import os
import re
import secrets
import shutil
import time

ITERATIONS = 200_000
LEGACY = ("chats.json", "knowledge.json")  # files from before accounts existed


class Accounts:
    def __init__(self, data_dir):
        self.dir = data_dir
        self.users_file = os.path.join(data_dir, "users.json")
        self.session_file = os.path.join(data_dir, "session.json")
        self.users = self._read(self.users_file, {"users": []})["users"]
        self.user = None
        sid = self._read(self.session_file, {}).get("user")
        if sid:
            self.user = next((u for u in self.users if u["id"] == sid), None)

    # ---------------------------------------------------------------- helpers
    @staticmethod
    def _read(path, default):
        try:
            with open(path, "r", encoding="utf-8") as f:
                return json.load(f)
        except Exception:
            return default

    @staticmethod
    def _write(path, data):
        tmp = path + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(data, f)
        os.replace(tmp, path)

    @staticmethod
    def _hash(password, salt):
        return hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), bytes.fromhex(salt), ITERATIONS).hex()

    def _find(self, name):
        key = name.strip().lower()
        return next((u for u in self.users if u["name"].lower() == key), None)

    def _remember(self, remember):
        if remember and self.user:
            self._write(self.session_file, {"user": self.user["id"]})
        elif os.path.isfile(self.session_file):
            os.remove(self.session_file)

    # ---------------------------------------------------------------- api
    def current_dir(self):
        if not self.user:
            return None
        d = os.path.join(self.dir, "users", self.user["id"])
        os.makedirs(d, exist_ok=True)
        return d

    def state(self):
        return {"user": self.user["name"] if self.user else None, "users": [u["name"] for u in self.users]}

    def signup(self, name, password, remember=True):
        name = (name or "").strip()
        if not re.fullmatch(r"[\w .\-]{2,24}", name):
            return {"ok": False, "error": "Name must be 2 to 24 letters, numbers or spaces."}
        if len(password or "") < 4:
            return {"ok": False, "error": "Password must be at least 4 characters."}
        if self._find(name):
            return {"ok": False, "error": "That name is taken on this PC. Log in instead."}
        salt = secrets.token_hex(16)
        user = {"id": "u" + secrets.token_hex(6), "name": name, "salt": salt, "hash": self._hash(password, salt),
                "created": int(time.time())}
        first = not self.users
        self.users.append(user)
        self._write(self.users_file, {"users": self.users})
        self.user = user
        if first:  # hand any chats made before accounts existed to the first account
            for f in LEGACY:
                src = os.path.join(self.dir, f)
                if os.path.isfile(src):
                    shutil.move(src, os.path.join(self.current_dir(), f))
        self._remember(remember)
        return {"ok": True, "user": name}

    def login(self, name, password, remember=True):
        user = self._find(name or "")
        # hash even when the name is unknown so both failures take the same time
        salt = user["salt"] if user else "00" * 16
        ok = hmac.compare_digest(self._hash(password or "", salt), user["hash"] if user else "")
        if not user or not ok:
            return {"ok": False, "error": "Wrong name or password."}
        self.user = user
        self._remember(remember)
        return {"ok": True, "user": user["name"]}

    def profile(self):
        d, total = self.current_dir(), 0
        if d:
            for root, _, files in os.walk(d):
                for f in files:
                    try:
                        total += os.path.getsize(os.path.join(root, f))
                    except OSError:
                        pass
        return {"ok": bool(self.user), "name": self.user["name"] if self.user else "", "created": (self.user or {}).get("created", 0), "bytes": total}

    def _verify(self, password):
        return bool(self.user) and hmac.compare_digest(self._hash(password or "", self.user["salt"]), self.user["hash"])

    def change_password(self, old, new):
        if not self._verify(old):
            return {"ok": False, "error": "Your current password is wrong."}
        if len(new or "") < 4:
            return {"ok": False, "error": "The new password must be at least 4 characters."}
        salt = secrets.token_hex(16)
        self.user["salt"], self.user["hash"] = salt, self._hash(new, salt)
        self._write(self.users_file, {"users": self.users})
        return {"ok": True}

    def rename(self, new):
        if not self.user:
            return {"ok": False, "error": "Log in first."}
        new = (new or "").strip()
        if not re.fullmatch(r"[\w .\-]{2,24}", new):
            return {"ok": False, "error": "Name must be 2 to 24 letters, numbers or spaces."}
        other = self._find(new)
        if other and other["id"] != self.user["id"]:
            return {"ok": False, "error": "That name is taken on this PC."}
        self.user["name"] = new
        self._write(self.users_file, {"users": self.users})
        return {"ok": True, "user": new}

    def delete(self, password):
        if not self._verify(password):
            return {"ok": False, "error": "Wrong password."}
        d = os.path.join(self.dir, "users", self.user["id"])
        shutil.rmtree(d, ignore_errors=True)
        self.users = [u for u in self.users if u["id"] != self.user["id"]]
        self._write(self.users_file, {"users": self.users})
        self.user = None
        self._remember(False)
        return {"ok": True}

    def logout(self):
        self.user = None
        self._remember(False)
        return {"ok": True}
