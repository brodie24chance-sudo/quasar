"""Run Python code from chats and agents in a locked-down process.

Enforced by Windows (cannot be bypassed by the code):
  * low integrity token: the code cannot write or delete anything outside its own run folder
  * job object: no child processes, 1 GB memory cap, killed when Moku closes, stopped at the time limit
Guard rails inside Python (moku_boot.py): no reading outside the run folder, no network, no ctypes or registry.
'Full access' (only ever started by a click from the user) runs without the low token and guard rails."""
import ctypes
import os
import secrets
import shutil
import subprocess
import threading
import time
from ctypes import wintypes

k32 = ctypes.WinDLL("kernel32", use_last_error=True)
adv = ctypes.WinDLL("advapi32", use_last_error=True)

CREATE_SUSPENDED, CREATE_NO_WINDOW, CREATE_UNICODE_ENVIRONMENT = 0x4, 0x08000000, 0x400
TOKEN_ALL = 0x0001 | 0x0002 | 0x0008 | 0x0080 | 0x0100  # assign primary, duplicate, query, adjust default, adjust sessionid
INFINITE_TIMEOUT = 0x102
MB = 1024 * 1024


class STARTUPINFO(ctypes.Structure):
    _fields_ = [("cb", wintypes.DWORD), ("lpReserved", wintypes.LPWSTR), ("lpDesktop", wintypes.LPWSTR),
                ("lpTitle", wintypes.LPWSTR), ("dwX", wintypes.DWORD), ("dwY", wintypes.DWORD), ("dwXSize", wintypes.DWORD),
                ("dwYSize", wintypes.DWORD), ("dwXCountChars", wintypes.DWORD), ("dwYCountChars", wintypes.DWORD),
                ("dwFillAttribute", wintypes.DWORD), ("dwFlags", wintypes.DWORD), ("wShowWindow", wintypes.WORD),
                ("cbReserved2", wintypes.WORD), ("lpReserved2", ctypes.c_void_p), ("hStdInput", wintypes.HANDLE),
                ("hStdOutput", wintypes.HANDLE), ("hStdError", wintypes.HANDLE)]


class PROCESS_INFORMATION(ctypes.Structure):
    _fields_ = [("hProcess", wintypes.HANDLE), ("hThread", wintypes.HANDLE), ("dwProcessId", wintypes.DWORD),
                ("dwThreadId", wintypes.DWORD)]


class SID_AND_ATTRIBUTES(ctypes.Structure):
    _fields_ = [("Sid", ctypes.c_void_p), ("Attributes", wintypes.DWORD)]


class BASIC(ctypes.Structure):
    _fields_ = [("PerProcessUserTimeLimit", ctypes.c_int64), ("PerJobUserTimeLimit", ctypes.c_int64),
                ("LimitFlags", wintypes.DWORD), ("MinimumWorkingSetSize", ctypes.c_size_t),
                ("MaximumWorkingSetSize", ctypes.c_size_t), ("ActiveProcessLimit", wintypes.DWORD),
                ("Affinity", ctypes.c_size_t), ("PriorityClass", wintypes.DWORD), ("SchedulingClass", wintypes.DWORD)]


class IOC(ctypes.Structure):
    _fields_ = [(n, ctypes.c_uint64) for n in ("a", "b", "c", "d", "e", "f")]


class EXT(ctypes.Structure):
    _fields_ = [("Basic", BASIC), ("Io", IOC), ("ProcessMemoryLimit", ctypes.c_size_t), ("JobMemoryLimit", ctypes.c_size_t),
                ("PeakProcessMemoryUsed", ctypes.c_size_t), ("PeakJobMemoryUsed", ctypes.c_size_t)]


H, P, D, B = wintypes.HANDLE, ctypes.c_void_p, wintypes.DWORD, wintypes.BOOL
k32.CreateJobObjectW.restype = H
k32.CreateJobObjectW.argtypes = [P, wintypes.LPCWSTR]
k32.GetCurrentProcess.restype = H
k32.SetInformationJobObject.argtypes = [H, ctypes.c_int, P, D]
k32.AssignProcessToJobObject.argtypes = [H, H]
k32.TerminateJobObject.argtypes = [H, ctypes.c_uint]
k32.ResumeThread.argtypes = [H]
k32.WaitForSingleObject.argtypes = [H, D]
k32.WaitForSingleObject.restype = D
k32.GetExitCodeProcess.argtypes = [H, ctypes.POINTER(D)]
k32.CloseHandle.argtypes = [H]
k32.LocalFree.argtypes = [P]
k32.CreateProcessW.argtypes = [wintypes.LPCWSTR, P, P, P, B, D, P, wintypes.LPCWSTR, P, P]
adv.OpenProcessToken.argtypes = [H, D, ctypes.POINTER(H)]
adv.DuplicateTokenEx.argtypes = [H, D, P, ctypes.c_int, ctypes.c_int, ctypes.POINTER(H)]
adv.ConvertStringSidToSidW.argtypes = [wintypes.LPCWSTR, ctypes.POINTER(ctypes.c_void_p)]
adv.GetLengthSid.argtypes = [P]
adv.SetTokenInformation.argtypes = [H, ctypes.c_int, P, D]
adv.CreateProcessAsUserW.argtypes = [H, wintypes.LPCWSTR, P, P, P, B, D, P, wintypes.LPCWSTR, P, P]


def _check(ok, what):
    if not ok:
        raise OSError(ctypes.get_last_error(), f"{what} failed")


def _low_token():
    """A copy of our own token, lowered to low integrity."""
    tok, dup = wintypes.HANDLE(), wintypes.HANDLE()
    _check(adv.OpenProcessToken(k32.GetCurrentProcess(), TOKEN_ALL, ctypes.byref(tok)), "OpenProcessToken")
    _check(adv.DuplicateTokenEx(tok, TOKEN_ALL, None, 2, 1, ctypes.byref(dup)), "DuplicateTokenEx")
    k32.CloseHandle(tok)
    sid = ctypes.c_void_p()
    _check(adv.ConvertStringSidToSidW("S-1-16-4096", ctypes.byref(sid)), "ConvertStringSidToSid")
    label = SID_AND_ATTRIBUTES(sid, 0x20)  # SE_GROUP_INTEGRITY
    size = ctypes.sizeof(label) + adv.GetLengthSid(sid)
    _check(adv.SetTokenInformation(dup, 25, ctypes.byref(label), size), "SetTokenInformation")  # TokenIntegrityLevel
    k32.LocalFree(sid)
    return dup


def _job(full):
    job = k32.CreateJobObjectW(None, None)
    info = EXT()
    flags = 0x2000 | 0x100 | 0x400  # kill on close, process memory cap, die on unhandled exception
    if not full:
        flags |= 0x8  # active process limit: no child processes at all
        info.Basic.ActiveProcessLimit = 1
    info.Basic.LimitFlags = flags
    info.ProcessMemoryLimit = (2048 if full else 1024) * MB
    _check(k32.SetInformationJobObject(job, 9, ctypes.byref(info), ctypes.sizeof(info)), "SetInformationJobObject")
    return job


def _env_block(work):
    env = {k: v for k, v in os.environ.items() if not k.upper().startswith("PYTHON")}
    env.update(TEMP=work, TMP=work, PYTHONDONTWRITEBYTECODE="1", PYTHONIOENCODING="utf-8", PYTHONUTF8="1")
    return "\0".join(f"{k}={v}" for k, v in sorted(env.items(), key=lambda kv: kv[0].upper())) + "\0\0"


class Runner:
    def __init__(self, python_dir, runs_dir):
        self.py = os.path.join(python_dir, "python.exe")
        self.boot = os.path.join(python_dir, "moku_boot.py")
        self.runs = runs_dir
        self.jobs = {}  # run id -> job handle, for Stop
        os.makedirs(runs_dir, exist_ok=True)
        # the run folders are the only place low-integrity code may write
        subprocess.run(["icacls", runs_dir, "/setintegritylevel", "(OI)(CI)low"], capture_output=True,
                       creationflags=CREATE_NO_WINDOW)
        threading.Thread(target=self._tidy, daemon=True).start()

    def available(self):
        return os.path.isfile(self.py) and os.path.isfile(self.boot)

    def _tidy(self):
        """Delete run folders older than a day."""
        cutoff = time.time() - 86400
        for d in os.listdir(self.runs):
            p = os.path.join(self.runs, d)
            try:
                if os.path.isdir(p) and os.path.getmtime(p) < cutoff:
                    shutil.rmtree(p, ignore_errors=True)
            except OSError:
                pass

    def stop(self, rid=None):
        for k, job in list(self.jobs.items()):
            if rid is None or k == rid:
                k32.TerminateJobObject(job, 1)
        return True

    def run(self, code, full=False, timeout=30, rid=None, _guard=True, read_dirs=()):
        if not self.available():
            return {"ok": False, "output": "Python is missing from this install.", "exit": -1, "ms": 0}
        rid = rid or secrets.token_hex(4)
        work = os.path.join(self.runs, time.strftime("%Y%m%d-%H%M%S-") + rid)
        os.makedirs(work, exist_ok=True)
        with open(os.path.join(work, "main.py"), "w", encoding="utf-8") as f:
            f.write(code)
        cmd = f'"{self.py}" -B -X utf8 "{self.boot}" "{work}" "{os.path.join(work, "main.py")}" {"full" if full else ("guard" if _guard else "low")}' + "".join(f' "{d}"' for d in read_dirs if d and os.path.isdir(d))
        si, pi = STARTUPINFO(), PROCESS_INFORMATION()
        si.cb = ctypes.sizeof(si)
        env = ctypes.create_unicode_buffer(_env_block(work))
        flags = CREATE_SUSPENDED | CREATE_NO_WINDOW | CREATE_UNICODE_ENVIRONMENT
        job = _job(full)
        token = None
        try:
            if full:
                ok = k32.CreateProcessW(None, ctypes.create_unicode_buffer(cmd), None, None, False, flags, env, work,
                                        ctypes.byref(si), ctypes.byref(pi))
            else:
                token = _low_token()
                ok = adv.CreateProcessAsUserW(token, None, ctypes.create_unicode_buffer(cmd), None, None, False, flags, env,
                                              work, ctypes.byref(si), ctypes.byref(pi))
            _check(ok, "CreateProcess")
            _check(k32.AssignProcessToJobObject(job, pi.hProcess), "AssignProcessToJobObject")
            self.jobs[rid] = job
            t0 = time.time()
            k32.ResumeThread(pi.hThread)
            timed_out = k32.WaitForSingleObject(pi.hProcess, int(timeout * 1000)) == INFINITE_TIMEOUT
            if timed_out:
                k32.TerminateJobObject(job, 1)
                k32.WaitForSingleObject(pi.hProcess, 5000)
            code_ = wintypes.DWORD()
            k32.GetExitCodeProcess(pi.hProcess, ctypes.byref(code_))
            ms = int((time.time() - t0) * 1000)
        finally:
            self.jobs.pop(rid, None)
            for h in (pi.hThread, pi.hProcess, token, job):
                if h:
                    k32.CloseHandle(h)
        try:
            with open(os.path.join(work, ".moku_out.txt"), encoding="utf-8", errors="replace") as f:
                out = f.read()
        except OSError:
            out = ""
        exit_code = code_.value if code_.value < 0x80000000 else code_.value - 0x100000000
        note = ""
        if timed_out:
            note = f"\n[stopped: took longer than {timeout} seconds]"
        elif exit_code == 1 and not out.strip():
            note = "\n[stopped: hit the memory limit or was stopped]"
        blocked = "Moku sandbox:" in out
        files = [f for f in os.listdir(work) if not f.startswith(".") and f != "main.py"]
        return {"ok": exit_code == 0 and not timed_out and "Traceback (most recent call last)" not in out,
                "output": (out + note).strip() or "(no output)", "exit": exit_code, "ms": ms, "timed_out": timed_out,
                "blocked": blocked, "full": full, "folder": work, "files": files[:20]}
