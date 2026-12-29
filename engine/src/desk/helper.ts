/*
  The one program that runs as a bot's desktop on a server (setup.ts puts it there, linux.ts runs it): root's own file, which the account
  Liner Code runs as may start as one of the desktops' accounts and as nobody else (sudo). It takes one word and answers over its own stdin
  and stdout, so nothing listens on a port: the screen is a socket in that account's home which only that account opens, and Chrome is
  driven over a pair of pipes. Python's own library alone, as a server has that and nothing of ours is put beside it.

  - wall     whether what fences the desktop off holds: it must not reach a door it opened itself on 127.0.0.1.
  - screen   the desktop, for as long as stdin stays open. Then everything of that account ends; its files stay.
  - rfb      the screen's own protocol (VNC), passed between stdin/stdout and its socket.
  - chrome   Chrome on that screen, driven over stdin/stdout. `plain`: the same Chrome with nothing driving it.
  - unchrome that Chrome closed, as its own Quit does.
  - app      a program on that screen: the terminal, or the files.
  - wipe     everything the account kept, for a bot that is deleted.
*/
export const DESK_HELPER = String.raw`#!/usr/bin/python3 -I
import json, os, pwd, re, shutil, signal, socket, subprocess, sys, threading, time

ME = pwd.getpwuid(os.getuid())
HOME = ME.pw_dir
RUN = os.path.join(HOME, ".liner")
SOCK = os.path.join(RUN, "screen")
DISPLAY = ":" + str(20 + int(re.sub(r"\D", "", ME.pw_name) or 0))
ENV = {"HOME": HOME, "USER": ME.pw_name, "LOGNAME": ME.pw_name, "SHELL": "/bin/bash", "PATH": "/usr/local/bin:/usr/bin:/bin", "LANG": "C.UTF-8", "DISPLAY": DISPLAY, "XDG_RUNTIME_DIR": RUN, "XDG_CONFIG_HOME": os.path.join(HOME, ".config"), "NO_AT_BRIDGE": "1"}

def say(**k):
    sys.stdout.write(json.dumps(k) + "\n")
    sys.stdout.flush()

def fail(why):
    say(fail=why)
    sys.exit(3)

def log():
    return open(os.path.join(RUN, "log"), "ab")

def chrome():
    try:
        with open("/etc/liner-code/chrome") as f:
            return f.read().strip()
    except OSError:
        pass
    return next((p for p in map(shutil.which, ["google-chrome-stable", "chromium", "chromium-browser"]) if p), None)

def wall():
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    s.listen(1)
    try:
        socket.create_connection(s.getsockname(), 0.5).close()
        return False
    except OSError:
        return True
    finally:
        s.close()

def end_all():
    # Everything of this account but this program itself.
    for sig in (signal.SIGTERM, signal.SIGKILL):
        try:
            os.kill(-1, sig)
        except OSError:
            return
        # Nobody is left once there is nobody to ask.
        for _ in range(15 if sig == signal.SIGTERM else 5):
            time.sleep(0.1)
            try:
                os.kill(-1, 0)
            except OSError:
                return

def start(args, **k):
    return subprocess.Popen(args, env=k.pop("env", ENV), cwd=HOME, stdin=subprocess.DEVNULL, stdout=log(), stderr=subprocess.STDOUT, start_new_session=True, **k)

def screen():
    if not wall():
        fail("wall")
    size = sys.argv[2] if len(sys.argv) > 2 and re.fullmatch(r"\d{3,4}x\d{3,4}", sys.argv[2]) else "1280x800"
    # One that was cut off (the engine killed) may have left its programs.
    end_all()
    for p in (SOCK, "/tmp/.X%s-lock" % DISPLAY[1:], "/tmp/.X11-unix/X%s" % DISPLAY[1:]):
        try:
            os.unlink(p)
        except OSError:
            pass
    x = start(["Xvnc", DISPLAY, "-geometry", size, "-depth", "24", "-rfbport", "-1", "-rfbunixpath", SOCK, "-rfbunixmode", "0600", "-SecurityTypes", "None", "-nolisten", "tcp", "-AlwaysShared", "-AcceptSetDesktopSize=0", "-desktop", "Computer", "-auth", cookie()])
    for _ in range(100):
        if os.path.exists(SOCK) and subprocess.run(["xdpyinfo"], env=ENV, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL).returncode == 0:
            break
        if x.poll() is not None:
            fail("screen")
        time.sleep(0.1)
    else:
        fail("screen")
    look()
    start(["hsetroot", "-solid", "#1f2937"])
    start(["dbus-run-session", "--", "openbox"])
    start(["tint2"])
    say(ready=True)
    threading.Thread(target=lambda: (x.wait(), end_all(), os._exit(4)), daemon=True).start()
    while sys.stdin.buffer.read1(4096):
        pass
    end_all()

def cookie():
    # Only this account's programs draw on its screen or read it: X's own socket is open to every account.
    f = os.path.join(RUN, "xauth")
    ENV["XAUTHORITY"] = f
    try:
        os.unlink(f)
    except OSError:
        pass
    subprocess.run(["xauth", "-f", f, "add", DISPLAY, ".", os.urandom(16).hex()], env=ENV, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=False)
    return f

def look():
    # The panel has the open windows alone: no clock of the server's, no menu.
    d = os.path.join(HOME, ".config", "tint2")
    os.makedirs(d, exist_ok=True)
    with open(os.path.join(d, "tint2rc"), "w") as f:
        f.write("\n".join(["rounded = 0", "background_color = #111827 100", "rounded = 4", "background_color = #374151 100", "panel_items = T", "panel_size = 100% 32", "panel_background_id = 1", "panel_padding = 6 3 6", "taskbar_mode = single_desktop", "task_text = 1", "task_icon = 1", "task_maximum_size = 220 26", "task_padding = 8 2 6", "task_font = sans 9", "task_font_color = #d1d5db 100", "task_active_background_id = 2", "wm_menu = 0", ""]))

def rfb():
    s = socket.socket(socket.AF_UNIX)
    s.connect(SOCK)
    def up():
        while True:
            b = sys.stdin.buffer.read1(65536)
            if not b:
                break
            s.sendall(b)
        os._exit(0)
    threading.Thread(target=up, daemon=True).start()
    out = sys.stdout.buffer
    while True:
        b = s.recv(262144)
        if not b:
            break
        out.write(b)
        out.flush()

def run_chrome():
    exe = chrome()
    if not exe:
        fail("chrome")
    plain = "plain" in sys.argv[2:]
    url = next((a for a in sys.argv[2:] if re.match(r"https?://", a)), None)
    ENV["XAUTHORITY"] = os.path.join(RUN, "xauth")
    profile = os.path.join(HOME, "chrome")
    for n in ("SingletonLock", "SingletonSocket", "SingletonCookie"):
        try:
            os.unlink(os.path.join(profile, n))
        except OSError:
            pass
    extra = []
    try:
        with open("/etc/liner-code/chrome-args") as f:
            extra = f.read().split()
    except OSError:
        pass
    args = [exe, "--user-data-dir=" + profile, "--no-first-run", "--no-default-browser-check", "--password-store=basic", "--start-maximized", "--restore-last-session", "--hide-crash-restore-bubble", "--disable-background-mode", *extra]
    if not plain:
        # Chrome reads what it is told on 3 and answers on 4.
        os.dup2(0, 13); os.dup2(1, 14); os.dup2(13, 3); os.dup2(14, 4); os.close(13); os.close(14)
        os.set_inheritable(3, True); os.set_inheritable(4, True)
        args.append("--remote-debugging-pipe")
    if url:
        args.append(url)
    null = os.open(os.devnull, os.O_RDWR)
    kept = log()
    out = kept.fileno()
    os.dup2(null, 0); os.dup2(out, 1); os.dup2(out, 2)
    os.chdir(HOME)
    os.execve(exe, args, ENV)

def unchrome():
    # Chrome is told to close as its own Quit does, so it keeps its tabs and its sign-ins.
    mark = "--user-data-dir=" + os.path.join(HOME, "chrome")
    def mine():
        for p in filter(str.isdigit, os.listdir("/proc")):
            try:
                with open("/proc/%s/cmdline" % p, "rb") as f:
                    a = f.read().decode("utf8", "replace").split("\0")
            except OSError:
                continue
            if mark in a and not any(x.startswith("--type=") for x in a) and int(p) != os.getpid():
                yield int(p)
    for sig, waits in ((signal.SIGTERM, 50), (signal.SIGKILL, 10)):
        for p in mine():
            try:
                os.kill(p, sig)
            except OSError:
                pass
        for _ in range(waits):
            if not any(True for _ in mine()):
                return say(closed=True)
            time.sleep(0.1)
    say(closed=False)

def app():
    ENV["XAUTHORITY"] = os.path.join(RUN, "xauth")
    what = {"terminal": ["xterm", "-maximized", "-fa", "Monospace", "-fs", "12", "-bg", "#111827", "-fg", "#e5e7eb"], "files": ["pcmanfm", "--no-desktop", HOME]}.get(sys.argv[2] if len(sys.argv) > 2 else "")
    if not what or not shutil.which(what[0]):
        fail("app")
    start(what)
    say(ready=True)

def wipe():
    end_all()
    for n in os.listdir(HOME):
        p = os.path.join(HOME, n)
        if os.path.isdir(p) and not os.path.islink(p):
            shutil.rmtree(p, ignore_errors=True)
        else:
            try:
                os.unlink(p)
            except OSError:
                pass
    say(wiped=True)

def main():
    os.umask(0o077)
    if not re.fullmatch(r"liner-desk[1-9]", ME.pw_name):
        fail("account")
    os.makedirs(RUN, exist_ok=True)
    # Short of memory, a server lets go of a desktop before it lets go of the bots.
    try:
        with open("/proc/self/oom_score_adj", "w") as f:
            f.write("900")
    except OSError:
        pass
    what = sys.argv[1] if len(sys.argv) > 1 else ""
    if what == "wall":
        say(wall=wall(), chrome=bool(chrome()))
    elif what in ("screen", "rfb", "app", "wipe", "unchrome"):
        {"screen": screen, "rfb": rfb, "app": app, "wipe": wipe, "unchrome": unchrome}[what]()
    elif what == "chrome":
        run_chrome()
    else:
        fail("word")

main()
`;
