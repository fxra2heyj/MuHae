"""Test helpers: throw-away data dir, backend on a free port, headless Chrome driven over CDP. Everything is killed by PID."""
import json
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CHROME = next((p for p in (r"C:\Program Files\Google\Chrome\Application\chrome.exe", r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe") if os.path.exists(p)), None)


def free_port():
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    p = s.getsockname()[1]
    s.close()
    return p


def get(url, timeout=3):
    with urllib.request.urlopen(url, timeout=timeout) as r:
        return r.read()


def jget(url, timeout=3):
    return json.loads(get(url, timeout))


def post(url, body):
    rq = urllib.request.Request(url, data=json.dumps(body).encode(), headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(rq, timeout=5) as r:
        return json.loads(r.read())


class Server:
    def __init__(self, data, **env):
        self.data, self.port = data, int(env.get("MUHAE_PORT") or free_port())
        self.base = f"http://127.0.0.1:{self.port}/"
        e = {**os.environ, "MUHAE_DATA": data, "MUHAE_PORT": str(self.port), "MUHAE_STANDALONE": "1", "PYTHONIOENCODING": "utf-8"}
        e.update({k: str(v) for k, v in env.items()})
        self.p = subprocess.Popen([sys.executable, os.path.join(ROOT, "server.py")], cwd=ROOT, env=e, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        for _ in range(100):
            try:
                if jget(self.base + "api/health", 1).get("ok"):
                    return
            except Exception:
                time.sleep(0.2)
        raise RuntimeError("server did not start")

    def state(self):
        return jget(self.base + "api/muhae/health/state")

    def stop(self):
        self.p.kill()
        self.p.wait()


class Chrome:
    """Headless Chrome with a CDP page session. ev() returns None when the page does not answer within the timeout."""

    def __init__(self, profile):
        import simple_websocket
        self.sw, self.port, self.id = simple_websocket, free_port(), 0
        self.p = subprocess.Popen([CHROME, "--headless=new", f"--remote-debugging-port={self.port}", f"--user-data-dir={profile}", "--no-first-run",
                                   "--no-default-browser-check", "--disable-gpu", "--disable-background-timer-throttling", "about:blank"],
                                  stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        for _ in range(100):
            try:
                tabs = [t for t in jget(f"http://127.0.0.1:{self.port}/json", 1) if t["type"] == "page"]
                if tabs:
                    self.ws = self.sw.Client.connect(tabs[0]["webSocketDebuggerUrl"])
                    break
            except Exception:
                time.sleep(0.2)
        else:
            raise RuntimeError("chrome did not start")
        self.cmd("Page.enable")

    @classmethod
    def attach(cls, port, url_part):
        """Drive an already running Chromium/WebView2 started with --remote-debugging-port."""
        import simple_websocket
        self = cls.__new__(cls)
        self.sw, self.port, self.id, self.p = simple_websocket, port, 0, None
        tab = next(t for t in jget(f"http://127.0.0.1:{port}/json", 2) if t["type"] == "page" and url_part in t["url"])
        self.ws = simple_websocket.Client.connect(tab["webSocketDebuggerUrl"])
        self.cmd("Page.enable")
        return self

    def cmd(self, method, params=None, timeout=10):
        self.id += 1
        i = self.id
        self.ws.send(json.dumps({"id": i, "method": method, "params": params or {}}))
        end = time.time() + timeout
        while time.time() < end:
            try:
                m = json.loads(self.ws.receive(timeout=max(0.1, end - time.time())) or "{}")
            except Exception:
                return None
            if m.get("id") == i:
                return m.get("result")
        return None

    def ev(self, expr, timeout=5):
        r = self.cmd("Runtime.evaluate", {"expression": expr, "returnByValue": True, "awaitPromise": True}, timeout)
        return None if r is None else r.get("result", {}).get("value")

    def nav(self, url, wait=3):
        self.cmd("Page.navigate", {"url": url}, 10)
        time.sleep(wait)

    def renderer_pids(self):
        ws = self.sw.Client.connect(jget(f"http://127.0.0.1:{self.port}/json/version")["webSocketDebuggerUrl"])
        ws.send(json.dumps({"id": 1, "method": "SystemInfo.getProcessInfo"}))
        try:
            m = json.loads(ws.receive(timeout=5))
        finally:
            ws.close()
        return [x["id"] for x in m.get("result", {}).get("processInfo", []) if x["type"] == "renderer"]

    def close(self):
        try:
            self.ws.close()
        except Exception:
            pass
        if self.p:
            self.p.kill()
            self.p.wait()


def kill_pids(pids):
    for p in pids:
        subprocess.run(["taskkill", "/PID", str(p), "/F"], capture_output=True)


def tmpdir(prefix):
    base = os.path.join(os.environ.get("TEMP", tempfile.gettempdir()), "muhae-rt")
    os.makedirs(base, exist_ok=True)
    return tempfile.mkdtemp(prefix=prefix, dir=base)


def cleanup(*dirs):
    for d in dirs:
        time.sleep(0.3)
        shutil.rmtree(d, ignore_errors=True)
