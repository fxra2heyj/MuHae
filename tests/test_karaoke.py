# Karaoke engine, offline and without the model: segment order and gaps, WAV, Range, upload checks, download hash, cache. The numpy part runs when the engine is installed (or MUHAE_KARAOKE_SITE points at its packages).
import hashlib, io, json, os, shutil, struct, sys, tempfile, threading, time, wave, zipfile
from http.server import BaseHTTPRequestHandler, HTTPServer
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
tmp = tempfile.mkdtemp()
site = os.environ.get("MUHAE_KARAOKE_SITE", "")
os.environ["MUHAE_DATA"] = tmp
from flask import Flask
from muhae import karaoke as k

try:
    S, F, SR = k.SEG, k.FADE, k.SR
    # order: from the position to the end, then the rest; a fade needs the segment before it
    done, order = set(), []
    while (i := k.next_seg(done, 5, 3)) is not None:
        done.add(i); order.append(i)
    assert order == [3, 4, 0, 1, 2], order
    assert k.next_seg({0}, 1, 9) is None and k.next_seg(set(), 1, 9) == 0
    assert (k.seg_count(1), k.seg_count(S), k.seg_count(S + 1)) == (1, 1, 2)
    assert (k.seg_at(0), k.seg_at(S), k.seg_at(S + F), k.seg_at(S - 1)) == (0, 0, 1, 0)
    n = 3 * S + 10
    assert k.reach(set(), 0, n) == 0 and k.reach({0}, 0, n) == S and k.reach({0, 1}, 5, n) == 2 * S and k.reach({0, 1, 2, 3}, 5, n) == n
    assert k.reach({1}, S, n) == S and k.reach({1}, S + F, n) == 2 * S and k.reach({0, 2}, 0, n) == S
    assert k.MARGIN > k.NFFT // 2 and 2 * k.MARGIN + S + F <= k.HOP * (k.DIM_T - 1)

    with wave.open(io.BytesIO(k.wav_header(100) + bytes(800))) as w:
        assert (w.getnchannels(), w.getframerate(), w.getsampwidth(), w.getnframes()) == (4, SR, 2, 100)

    for bad in ("", "short", "../../../etc", "..\\..\\wind", "a" * 12, "abcdefghij\n", "abc/efghijk", "abcdefghijé"):
        assert not k.valid_id(bad), bad
    assert k.valid_id("G8YNFjruzPk") and k._path("aaaaaaaaaaa", ".wav") != k._path("aaaaaaaaaaA", ".wav").lower()

    # a stand-in worker that speaks the real protocol: music = mix, vocals = 0, one segment per 50 ms
    fake = os.path.join(tmp, "fake.py")
    with open(fake, "w") as f:
        f.write(f"""
import sys, json, threading, time, os
sys.path.insert(0, {os.path.dirname(os.path.dirname(os.path.abspath(__file__)))!r})
from muhae.karaoke import next_seg, seg_count, SEG
now = {{}}
def listen():
    for l in sys.stdin:
        m = json.loads(l)
        if 'pcm' in m: m['done'] = set(); now.clear()
        if m.get('drop'): now.clear()
        else: now.update(m)
    os._exit(0)
threading.Thread(target=listen, daemon=True).start()
while True:
    time.sleep(.05)
    s = dict(now)
    if 'pcm' not in s: continue
    i = next_seg(s['done'], seg_count(s['total']), s['at'])
    if i is None: continue
    if os.path.exists({os.path.join(tmp, 'die')!r}): os._exit(3)
    try:
        with open(s['pcm'], 'rb') as f: f.seek(i * SEG * 4); d = f.read(SEG * 4)
        with open(s['wav'], 'r+b') as f: f.seek(44 + i * SEG * 8); f.write(b''.join(d[j:j + 4] + bytes(4) for j in range(0, len(d), 4)))
    except OSError: continue
    s['done'].add(i); print(json.dumps(dict(job=s['job'], seg=i, took=.05)), flush=True)
""")
    app = Flask("t"); k.register_routes(app); c = app.test_client(); u = "/api/muhae/karaoke/"
    A, B = "aaaaaaaaaaa", "bbbbbbbbbbb"
    pcm = struct.pack("<hh", 100, -200) * (12 * S + 7)
    assert c.post(u + f"prepare/{A}", data=pcm[:400]).status_code == 409      # not installed
    k.installed = lambda: True
    k._worker_cmd = lambda: [sys.executable, fake]
    assert c.get(u + "state/..%5C..%5Cxxxxxx").status_code == 400
    assert c.post(u + f"prepare/{A}", data=b"").status_code == 400 and c.post(u + f"prepare/{A}", data=b"abc").status_code == 400
    assert c.post(u + f"prepare/{A}", data=pcm[:400], headers={"Origin": "https://evil.example"}).status_code == 403
    real, k.MAX_SECONDS = k.MAX_SECONDS, 10
    r = c.post(u + f"prepare/{A}", data=pcm); assert r.status_code == 413 and r.json["error"]
    k.MAX_SECONDS = real
    assert c.get(u + f"state/{A}").json["state"] == "none" and c.get(u + f"stream/{A}").status_code == 404

    st = c.post(u + f"prepare/{A}?at=26", data=pcm).json
    assert st["state"] == "working" and abs(st["duration"] - len(pcm) / 4 / SR) < .001, st
    size = 44 + len(pcm) * 2
    r = c.get(u + f"stream/{A}", headers={"Range": f"bytes={44 + 30 * SR * 8}-{44 + 30 * SR * 8 + 7}"})      # waits for the part, then answers
    assert r.status_code == 206 and r.data == struct.pack("<hhhh", 100, -200, 0, 0) and r.headers["Content-Range"].endswith(f"/{size}")
    aim = k._job.at
    r = c.get(u + f"stream/{A}", headers={"Range": f"bytes=0-{43 + k.PROBE * 8}"}); assert len(r.data) == 44 + k.PROBE * 8 and k._job.at == aim      # opening the file waits for nothing
    assert 0 not in k._job.done
    st = c.get(u + f"state/{A}?at=30").json; assert st["ahead"] > 0 and st["eta"] is not None, st
    r = c.get(u + f"stream/{A}"); assert r.status_code == 200 and len(r.data) == size and r.data[44:] == struct.pack("<hhhh", 100, -200, 0, 0) * (len(pcm) // 4)
    time.sleep(.2)
    st = c.get(u + f"state/{A}?at=10").json; assert st["state"] == "ready" and st["done"] == 1 and abs(st["ahead"] - (st["duration"] - 10)) < .01, st
    assert not os.path.exists(k._path(A, ".pcm"))
    assert c.get(u + f"stream/{A}", headers={"Range": f"bytes={size}-"}).status_code == 416
    r = c.get(u + f"stream/{A}", headers={"Range": "bytes=-4"}); assert r.status_code == 206 and len(r.data) == 4

    # a newer song replaces an unfinished one; stop removes the unfinished one and ends its stream, finished songs stay
    c.post(u + f"prepare/{B}", data=pcm)
    got = []
    t = threading.Thread(target=lambda: got.append(len(app.test_client().get(u + f"stream/{B}").data))); t.start(); time.sleep(.1)
    assert c.post(u + f"stop/{B}").json["state"] == "none"
    t.join(2); assert not t.is_alive() and got[0] < size
    assert not os.path.exists(k._path(B, ".wav")) and c.get(u + f"state/{A}").json["state"] == "ready"
    # a worker that dies gives an error, and the next song starts a new one
    open(os.path.join(tmp, "die"), "w").close()
    c.post(u + f"prepare/{B}", data=pcm)
    end = time.time() + 5
    while (st := c.get(u + f"state/{B}").json)["state"] == "working" and time.time() < end: time.sleep(.05)
    assert st["state"] == "error" and st["error"]
    os.remove(os.path.join(tmp, "die"))
    assert c.post(u + f"prepare/{B}", data=pcm).json["state"] == "working"
    c.post(u + f"stop/{B}"); k._kill_worker(); cmd, k._worker_cmd = k._worker_cmd, lambda: [os.path.join(tmp, "missing.exe")]
    assert c.post(u + f"prepare/{B}", data=pcm).status_code == 500 and c.get(u + f"state/{B}").json["state"] == "none"
    k._worker_cmd = cmd
    assert c.post(u + f"prepare/{B}", data=pcm).json["state"] == "working"
    # least recently used first; the song being made is never evicted; leftovers of a crash go at startup
    os.utime(k._path(A, ".wav"), (1, 1)); k.trim_cache(0); assert not os.path.exists(k._path(A, ".wav")) and os.path.exists(k._path(B, ".wav"))
    k._kill_worker(); k._job = None; k.tidy(); assert not os.listdir(os.path.join(k.DIR, "songs"))

    # downloads: wrong hash is deleted, a partial file continues with Range
    body, seen = os.urandom(300000), []
    class H(BaseHTTPRequestHandler):
        def do_GET(self):
            rng = self.headers.get("Range"); seen.append(rng); d = body[int(rng[6:-1]):] if rng else body
            self.send_response(206 if rng else 200); self.send_header("Content-Length", str(len(d))); self.end_headers(); self.wfile.write(d)
        def log_message(self, *a): pass
    srv = HTTPServer(("127.0.0.1", 0), H); threading.Thread(target=srv.serve_forever, daemon=True).start()
    url, p, sha = f"http://127.0.0.1:{srv.server_port}/x", os.path.join(tmp, "x"), hashlib.sha256(body).hexdigest()
    try:
        k.fetch(url, p, len(body), "0" * 64); raise SystemExit("expected a hash error")
    except k.Problem:
        assert not os.path.exists(p)
    with open(p, "wb") as f: f.write(body[:1000])
    k.fetch(url, p, len(body), sha); assert seen[-1] == "bytes=1000-" and open(p, "rb").read() == body
    with zipfile.ZipFile(p, "w") as z: z.writestr("../evil.txt", "x")
    try:
        k.unpack(p, os.path.join(tmp, "site")); raise SystemExit("expected an unsafe path error")
    except k.Problem:
        assert not os.path.exists(os.path.join(tmp, "evil.txt"))
    srv.shutdown()

    sys.path.insert(0, site or os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "karaoke", "engine", "site"))
    try:
        import numpy as np
    except ImportError:
        print("numpy part skipped: engine not installed")
    else:
        rng = np.random.default_rng(1)
        mix = rng.integers(-32768, 32768, (2, 5000), np.int16)
        out = k.split(mix, rng.normal(0, 1, (2, 5000)).astype(np.float32)).astype(int)
        assert (out[:, :2] + out[:, 2:] == mix.T).all()
        # a "model" that calls half of everything music: whatever the order, the vocals are the other half, without audible seams
        k.COMP = 1
        total = 3 * S + 12345
        one = np.arange(total)
        sig = np.stack((np.sin(one / 20) * 9000 + np.sin(one / 3) * 5000, np.sin(one / 11) * 7000)).astype("<i2")      # different left and right
        a, b = os.path.join(tmp, "i.pcm"), os.path.join(tmp, "o.wav")
        sig.T.tofile(a)
        # fast PC: left and right apart. Slow PC: the middle, for the whole song, even when later runs are quick
        for slow in (0, .2):
            runs = []
            def model(x):
                runs.append(1); time.sleep(slow if len(runs) < 3 else 0); return x / 2
            k.MIN_SPEED = S / SR / .3
            with open(b, "wb") as f: f.write(k.wav_header(total)); f.truncate(44 + total * 8)
            song, sep, wide = k.Song(a, b, total), k.Separator(model), set()
            while (i := k.next_seg(song.done, k.seg_count(total), 2)) is not None: song.step(sep, i); wide.add(sep.wide)
            assert wide == {not slow} and len(runs) == (6 if slow else 8), (wide, len(runs))
            got = np.fromfile(b, "<i2", offset=44).reshape(-1, 4).astype(int)
            assert (got[:, :2] + got[:, 2:] == sig.T).all()
            want = np.repeat(sig.mean(0)[None], 2, 0) / 2 if slow else sig / 2
            off = abs(got[:, 2:] - want.T)[k.NFFT:-k.NFFT].max(); assert off <= 3, (slow, off)
        # graphics card or processor: only a fast card with the right answer is used, and one that fails twice is left alone
        class Ort:
            SessionOptions = type("O", (), {"add_session_config_entry": lambda *a: None})
            def __init__(self, gpu): self.gpu, self.tries = gpu, 0
            def get_available_providers(self): return ["DmlExecutionProvider", "CPUExecutionProvider"]
            def InferenceSession(self, model, o, providers):
                gpu = providers[0] != "CPUExecutionProvider"; self.tries += gpu
                f = self.gpu if gpu else lambda x: x / 2
                return type("S", (), {"get_providers": lambda s: ["DmlExecutionProvider" if gpu else "CPUExecutionProvider"], "run": lambda s, _, i: [f(i["input"])]})()
        def boom(x): raise RuntimeError("device removed")
        def lag(x): time.sleep(.05); return x / 2
        note, m = os.path.join(tmp, "gpu.json"), os.path.join(tmp, "model.onnx")
        k.GPU_FAST = .04
        one = np.ones((1, 4, k.DIM_F, k.DIM_T), np.float32)
        for gpu, want in ((lambda x: x / 2, "gpu"), (lambda x: x * np.nan, "cpu"), (lambda x: x / 3, "cpu"), (lag, "cpu"), (boom, "cpu")):
            if os.path.exists(note): os.remove(note)
            o = Ort(gpu)
            for _ in range(4): run, dev = k.open_model(o, m); assert dev == want and (run(one) == .5).all(), (want, dev)
            assert o.tries == (4 if want == "gpu" else 2), (want, o.tries)
        os.remove(note); alive = [True]
        run, dev = k.open_model(Ort(lambda x: x / 2 if alive[0] else boom(x)), m); alive[0] = False
        assert dev == "gpu" and (run(one) == .5).all()      # the card is lost later: the processor goes on
    print("ok")
finally:
    k._kill_worker()
    shutil.rmtree(tmp, ignore_errors=True)
