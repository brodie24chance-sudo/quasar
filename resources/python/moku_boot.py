"""Runs inside the code sandbox before the user's code. Arguments: <workdir> <codefile> <mode: guard|full>.

Windows already enforces the hard limits from outside (low integrity token: no writes outside the work folder;
job object: no child processes, memory cap, timeout). These audit-hook guard rails add: no reading files outside
the work folder and Python's own folder, no network, no ctypes or registry. Guard rails can be bypassed by
determined code; the Windows limits cannot."""
import os
import sys

work, code_file, mode = sys.argv[1], sys.argv[2], sys.argv[3]
extra_read = sys.argv[4:]  # folders the code may also read (an agent's workspace)
LIMIT = 200_000


class Capped:
    """stdout/stderr that stop growing after LIMIT characters, so an output flood cannot fill the disk."""

    def __init__(self, stream):
        self.s, self.n, self.cut = stream, 0, False

    def write(self, t):
        if self.n >= LIMIT:
            if not self.cut:
                self.cut = True
                self.s.write("\n[output cut off after 200,000 characters]\n")
            return len(t)
        t = t[:LIMIT - self.n]
        self.n += len(t)
        return self.s.write(t)

    def flush(self):
        self.s.flush()

    def __getattr__(self, k):
        return getattr(self.s, k)


out = open(os.path.join(work, ".moku_out.txt"), "w", encoding="utf-8", buffering=1)
sys.stdout = sys.stderr = Capped(out)
os.chdir(work)

if mode == "guard":
    real = lambda p: os.path.normcase(os.path.realpath(p))
    WORK, PY = real(work), real(sys.prefix)
    READ = [real(d) for d in extra_read if os.path.isdir(d)]
    blocked_mods = {"ctypes", "_ctypes", "winreg", "_winreg", "_winapi", "msvcrt", "socket", "_socket", "ssl", "_ssl",
                    "multiprocessing", "_multiprocessing", "subprocess", "_posixsubprocess"}
    already = set(sys.modules)

    def inside(p, root):
        try:
            return os.path.commonpath([real(p), root]) == root
        except (ValueError, TypeError, OSError):
            return False

    def deny(what):
        raise PermissionError(f"Moku sandbox: {what} is not allowed here. Ask for full access if you really need it.")

    LIBS = real(os.path.join(sys.prefix, "Lib", "site-packages"))  # bundled sympy / mpmath

    # sympy loads ctypes (optional speed-ups) and subprocess (a printing helper) when it starts. Only these few
    # modules may be pulled in by the bundled libraries or by the standard-library modules that load them. Using them
    # to reach Windows or start programs stays blocked by the ctypes.* / subprocess.* audit events and by the Windows
    # job (no child processes). socket, ssl, winreg and multiprocessing can never be imported this way.
    LIB_OK = {"ctypes", "_ctypes", "subprocess", "msvcrt", "_winapi"}
    LIB_PARENTS = {"ctypes", "subprocess", "ntpath", "importlib"}

    def imported_by_library(name):
        if name not in LIB_OK:
            return False
        f = sys._getframe(2)
        while f is not None and f.f_code.co_filename.startswith("<frozen"):
            f = f.f_back
        if f is None or f.f_code.co_filename in ("main.py", "<string>"):
            return False
        return inside(f.f_code.co_filename, LIBS) or (f.f_globals.get("__name__") or "").split(".")[0] in LIB_PARENTS

    def hook(event, args):
        # `import ctypes` itself looks up kernel32's GetLastError; allow exactly that and nothing else from ctypes
        if event == "ctypes.dlopen" and args and args[0] == "kernel32":
            return
        if event == "ctypes.dlsym" and len(args) > 1 and args[1] == "GetLastError":
            return
        if event == "import":
            name = (args[0] or "").split(".")[0]
            if name in blocked_mods and name not in already and not imported_by_library(name):
                deny(f"importing {name}")
        elif event == "open":
            path = args[0]
            if isinstance(path, int):
                return
            path = os.fsdecode(path)
            if not (inside(path, WORK) or inside(path, PY) or any(inside(path, r) for r in READ)):
                deny(f"opening {path}")
            m = args[1] or "r"
            if any(c in str(m) for c in "wax+") and not inside(path, WORK):
                deny(f"writing {path}")
        elif event in ("os.remove", "os.rename", "os.rmdir", "os.mkdir", "os.chmod", "os.truncate", "os.link",
                       "os.symlink", "shutil.rmtree", "shutil.move", "shutil.copyfile"):
            for a in args:
                if isinstance(a, (str, bytes, os.PathLike)) and not inside(os.fsdecode(a), WORK):
                    deny(f"{event} on {os.fsdecode(a)}")
        elif event in ("os.listdir", "os.scandir"):
            p = args[0] if args and args[0] is not None else "."
            if isinstance(p, (str, bytes, os.PathLike)) and not (inside(os.fsdecode(p), WORK) or inside(os.fsdecode(p), PY)
                                                                 or any(inside(os.fsdecode(p), r) for r in READ)):
                deny(f"listing {os.fsdecode(p)}")
        elif event.startswith(("subprocess.", "os.system", "os.exec", "os.spawn", "os.posix_spawn", "os.startfile",
                               "socket.", "ctypes.", "winreg.", "_winapi.", "os.kill")):
            deny(event)

    sys.addaudithook(hook)

try:
    with open(code_file, encoding="utf-8") as f:
        src = f.read()
    g = {"__name__": "__main__", "__file__": "main.py"}
    exec(compile(src, "main.py", "exec"), g)
except SystemExit:
    pass
except BaseException as e:
    import traceback  # show only the user's own lines, not Moku's wrapper
    frames = [f for f in traceback.extract_tb(e.__traceback__) if not f.filename.endswith("moku_boot.py")]
    msg = "".join(traceback.format_exception_only(type(e), e))
    sys.stderr.write(("Traceback (most recent call last):\n" + "".join(traceback.format_list(frames)) if frames else "") + msg)
finally:
    out.flush()
