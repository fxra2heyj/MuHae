"""Real desktop shell smoke test (opens the actual MuHae window for ~1 minute): off-screen window.json is recentered, and a page
frozen by the test hook is detected by the real watchdog and brought back by the reload ladder (renderer kill on real WebView2).
Usage: python tests/check_shell.py   (own data dir, own ports; kills only the processes it started)"""
import ctypes
import ctypes.wintypes as wt
import json
import os
import subprocess
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import _rt as rt

d = rt.tmpdir("shell")
port, dbg = rt.free_port(), rt.free_port()
os.environ["MUHAE_DATA"] = d
sys.path.insert(0, rt.ROOT)
import webview_app as wa    # only for the monitor helpers

key = wa._setup_key(wa._monitors())
json.dump({key: {"rect": [-32000, -32000, 1280, 820], "max": False}}, open(os.path.join(d, "window.json"), "w"))
env = {**os.environ, "MUHAE_PORT": str(port), "MUHAE_TEST_FREEZE_ON_RESTORE": "1", "MUHAE_WATCHDOG_AUTO": "reload", "MUHAE_FREEZE_S": "6",
       "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS": f"--remote-debugging-port={dbg}"}
env.pop("MUHAE_STANDALONE", None)
p = subprocess.Popen([sys.executable, os.path.join(rt.ROOT, "webview_app.py")], cwd=rt.ROOT, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
base = f"http://127.0.0.1:{port}/"
ch = None
try:
    for _ in range(120):
        try:
            if rt.jget(base + "api/muhae/health/state", 1)["ready"]:
                break
        except Exception:
            pass
        time.sleep(1)
    else:
        raise SystemExit("FAIL app never became ready")
    print("ready; recovery.json runs:", len(json.load(open(os.path.join(d, "recovery.json")))["runs"]))
    # window geometry: find the main window by its property and compare with the monitors
    u = ctypes.windll.user32
    found = []
    cb = ctypes.WINFUNCTYPE(ctypes.c_int, ctypes.c_void_p, ctypes.c_void_p)(lambda h, _: (found.append(h) if u.GetPropW(h, "MuHae.Main") else None) or 1)
    u.EnumWindows(cb, 0)
    r = wt.RECT(); u.GetWindowRect(found[0], ctypes.byref(r))
    vis = any(min(r.right, m[2]) - max(r.left, m[0]) > 300 and min(r.bottom, m[3]) - max(r.top, m[1]) > 300 for m in wa._monitors())
    print("window rect", (r.left, r.top, r.right, r.bottom), "visible:", vis)
    assert vis, "window off-screen"
    ch = rt.Chrome.attach(dbg, f"127.0.0.1:{port}")
    ch.ev("localStorage.setItem('muhae.session',JSON.stringify({queue:[{id:'FROZE000001',title:'t',artist:'a',thumbnail:''}],index:0,pos:1}))")
    time.sleep(6)
    ch.nav(base, 0)
    t0 = time.time()
    froze = False
    while time.time() - t0 < 90:
        try:
            s = rt.jget(base + "api/muhae/health/state", 1)
        except Exception:
            s = {}
        froze = froze or (s.get("hb_age") or 0) > 5
        if froze and s.get("ready") and (s.get("hb_age") or 99) < 4:
            print(f"recovered {time.time() - t0:.0f}s after the freeze")
            break
        time.sleep(1)
    else:
        raise SystemExit(f"FAIL not recovered (froze={froze})")
    st = json.load(open(os.path.join(d, "recovery.json")))
    print("bad tracks:", st["bad"], "safe:", st["safe"])
    assert "FROZE000001" in st["bad"]
    print("PASS check_shell")
finally:
    ch and ch.close()
    subprocess.run(["taskkill", "/PID", str(p.pid), "/T", "/F"], capture_output=True)
    # a restart (safe mode) starts a detached new instance: find it through its WebView2 profile (our temp dir) and kill that tree
    ps = ("$d='%s'; Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like \"*$d*\" -and $_.Name -eq 'msedgewebview2.exe' } | "
          "ForEach-Object { $_.ParentProcessId } | Sort-Object -Unique | ForEach-Object { taskkill /PID $_ /T /F | Out-Null }" % d.replace("'", "''"))
    subprocess.run(["powershell", "-NoProfile", "-Command", ps], capture_output=True)
    for _ in range(3):
        subprocess.run(["powershell", "-NoProfile", "-Command", ps], capture_output=True)
        time.sleep(1)
    try:
        print(open(os.path.join(d, "logs", "recovery.log")).read())
    except OSError:
        pass
    rt.cleanup(d)
