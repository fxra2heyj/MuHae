"""Karaoke: splits a song into music and vocals with UVR-MDX-NET KARA 2. The engine (numpy, onnxruntime, model) is downloaded on demand and runs in its own process."""
from __future__ import annotations

import hashlib
import json
import logging
import os
import re
import select
import shutil
import socket
import struct
import subprocess
import sys
import threading
import time
import zipfile

from muhae import paths as muhae_paths

logger = logging.getLogger("MuHae.karaoke")

SR = 44100
NFFT, HOP, DIM_F, DIM_T, COMP = 5120, 1024, 2048, 256, 1.065   # from UVR's model_data, key 1d64a6d2c30f709b8c9b4ce1366d96ee
SEG = 5 * SR                                  # new audio per model run
FADE = SR // 4                                # crossfade with the previous segment, at the start of each segment
MARGIN = (HOP * (DIM_T - 1) - SEG - FADE) // 2   # context the model sees on both sides and that is thrown away
MIN_SPEED = 1.5                               # times real time that two runs per block must reach
PROBE = 49152                                  # samples at the start that a player reads just to open the file: the plain song until they are separated
GPU_FAST = 0.35                               # seconds per model run: a slower graphics card is left to draw the interface
AHEAD = 30 * SR                               # with this much ready after the playhead the worker rests as long as it works
MAX_SECONDS = 15 * 60
MAX_CACHE = 1500 * 1024 ** 2
IDLE = 60                                     # seconds without work before the worker is closed
HEAD = 44
FRAME = 8                                     # bytes per output sample: 4 channels, s16

DIR = os.path.join(muhae_paths.DATA_DIR, "karaoke")
MODEL = {"name": "UVR-MDX-NET Karaoke 2", "size": 52786726, "license": "MIT", "url": "https://huggingface.co/AI4future/RVC"}
PYPI = "https://files.pythonhosted.org/packages/"
FILES = (   # name, size, sha256, url
    ("model.onnx", 52786726, "bf32e15105a09c0f7dddd2b67346146334d6f3ecb399ed7638eba2ab07cbf5f4",
     "https://huggingface.co/AI4future/RVC/resolve/1e08b7b9fbf50c7bd425e037412d81d712457f8c/UVR_MDXNET_KARA_2.onnx"),
    ("numpy.whl", 14277821, "5b527e3b2b601d6c9cd38ff18bdc06c8a78f22d79f2c691044d0e21302c57774",
     PYPI + "48/1d/aeee1f52708337ff427aefb5b69e9eb32f78c03cae4bfdaa6c3740fe0d0a/numpy-2.6.0-cp314-cp314-win_amd64.whl"),
    ("onnxruntime.whl", 25571098, "51d86bb949488e572b00422f344990a4a81d982416d73b6c0e4ced2bcd423d19",      # the DirectML build: any DirectX 12 graphics card, and the CPU
     PYPI + "b7/04/816932a3ade867a687e406716ca76e0774c6b921545b45818e3ebfcc54ce/onnxruntime_directml-1.24.4-cp314-cp314-win_amd64.whl"),
    ("msvc.whl", 2110765, "55a017355394fa78f87dbab6967cf2131398671ca0a77f8c97dadfc6c6f3de38",   # msvcp140.dll for PCs without the VC++ runtime
     PYPI + "57/99/0571bb13baed5596b7b941254a51ed1bb70fa81e6f8d2bac25b104a84aa3/msvc_runtime-14.51.36231-cp314-cp314-win_amd64.whl"),
)
SUPPORTED = sys.platform == "win32" and "AMD64" in sys.version and sys.version_info[:2] == (3, 14)      # what the pinned wheels are built for


class Problem(Exception):
    """An error whose text is shown to the user."""


# ---- segments: segment i makes samples [i*SEG, (i+1)*SEG); its first FADE samples also need segment i-1 ----
def seg_count(total: int) -> int:
    return -(-total // SEG)


def seg_at(x: int) -> int:
    """The first segment that playback from sample x needs."""
    i = x // SEG
    return i - 1 if i and x - i * SEG < FADE else i


def next_seg(done, count: int, start: int):
    """From the playback position to the end, then what is before it."""
    return next((i for i in (*range(start, count), *range(min(start, count))) if i not in done), None)


def reach(done, x: int, total: int) -> int:
    """How far the finished audio goes from sample x without a gap."""
    while x < total:
        i = x // SEG
        fade = i > 0 and x - i * SEG < FADE
        if i not in done or (fade and i - 1 not in done):
            break
        x = i * SEG + FADE if fade else (i + 1) * SEG
    return min(x, total)


def wav_header(total: int) -> bytes:
    n = total * FRAME
    return struct.pack("<4sI4s4sIHHIIHH4sI", b"RIFF", 36 + n, b"WAVE", b"fmt ", 16, 1, 4, SR, SR * FRAME, FRAME, 16, b"data", n)


# ---- worker process ----
def split(mix, music):
    """int16 mix and float music (2, n) -> int16 (n, 4): music L, R, vocals L, R. music + vocals == mix exactly."""
    import numpy as np
    mix = mix.astype(np.int32)
    vocals = np.clip(mix - np.rint(np.clip(music * 32768, -32768, 32767)).astype(np.int32), -32768, 32767)
    return np.concatenate((mix - vocals, vocals)).T.astype("<i2")


def vocals(run, x):
    """Vocals of one channel x (HOP*(DIM_T-1)+NFFT samples); the outer NFFT/2 samples are only context and are cut off."""
    import numpy as np
    win = (0.5 - 0.5 * np.cos(2 * np.pi * np.arange(NFFT) / NFFT)).astype(np.float32)
    spec = np.fft.rfft(np.lib.stride_tricks.sliding_window_view(x, NFFT)[::HOP] * win).T
    spec[:3] = 0
    spec[DIM_F:] = 0      # over 17.6 kHz the model says nothing: that stays in the music
    part = spec[:DIM_F]
    out = run(np.stack((part.real, part.imag) * 2)[None].astype(np.float32))[0]
    part[3:] -= ((out[0] + out[2] + 1j * (out[1] + out[3])) * (COMP / 2))[3:]
    frames = np.fft.irfft(spec.T, NFFT) * win
    y, norm = np.zeros(len(x), np.float32), np.zeros(len(x), np.float32)
    for t in range(DIM_T):
        y[t * HOP:t * HOP + NFFT] += frames[t]
        norm[t * HOP:t * HOP + NFFT] += win * win
    cut = slice(NFFT // 2, -(NFFT // 2))
    return y[cut] / norm[cut]


class Separator:
    """Mix (2, n) -> music. The model always hears one signal on both channels: given real stereo it takes wide, layered choruses for backing vocals and leaves the lead in.
    Left and right apart cut the vocals best but cost two runs; a PC too slow for that gets one run on the middle. Chosen on the first block, before anything is written, and then kept."""
    def __init__(self, run):
        self.run, self.wide = run, None

    def __call__(self, x):
        import numpy as np
        both = None
        if self.wide is not False:
            left, t = vocals(self.run, x[0]), time.perf_counter()
            both = np.stack((left, vocals(self.run, x[1])))
            if self.wide is None:      # the first run also warms the model up, so only the second one counts
                self.wide = 2 * (time.perf_counter() - t) * MIN_SPEED <= SEG / SR
        return x[:, NFFT // 2:-(NFFT // 2)] - (both if self.wide else vocals(self.run, x.mean(0)))


class Song:
    """Writes finished segments of one song into its WAV, in any order."""
    def __init__(self, pcm: str, wav: str, total: int):
        self.pcm, self.wav, self.total, self.done, self.heads, self.tails = pcm, wav, total, set(), {}, {}

    def mix(self, a: int, b: int):
        import numpy as np
        lo, hi = max(a, 0), max(min(b, self.total), 0)
        out = np.zeros((2, b - a), np.int16)
        if hi > lo:
            out[:, lo - a:hi - a] = np.fromfile(self.pcm, "<i2", (hi - lo) * 2, offset=lo * 4).reshape(-1, 2).T
        return out

    def put(self, a: int, music) -> None:
        b = min(a + music.shape[1], self.total)
        if b > a:
            data = split(self.mix(a, b), music[:, :b - a]).tobytes()
            with open(self.wav, "r+b") as f:
                f.seek(HEAD + a * FRAME)
                f.write(data)

    def join(self, i: int) -> None:
        import numpy as np
        if i in self.heads and i - 1 in self.tails:
            w = (np.arange(FADE, dtype=np.float32) + 0.5) / FADE
            self.put(i * SEG, self.heads.pop(i) * w + self.tails.pop(i - 1) * (1 - w))

    def step(self, separate, i: int) -> None:
        import numpy as np
        a = i * SEG - MARGIN
        ctx = self.mix(a - NFFT // 2, a + HOP * (DIM_T - 1) + NFFT // 2).astype(np.float32) / 32768
        music = separate(ctx)[:, MARGIN:MARGIN + SEG + FADE]
        self.put(i * SEG + (FADE if i else 0), music[:, FADE if i else 0:SEG])
        if i:
            self.heads[i] = music[:, :FADE].copy()
        self.tails[i] = music[:, SEG:].copy()
        self.join(i)
        self.join(i + 1)
        self.done.add(i)


def _session(ort, model: str, gpu: bool):
    o = ort.SessionOptions()
    o.intra_op_num_threads = min(6, max(1, (os.cpu_count() or 4) // 2))      # more threads burn far more CPU time for almost no speed
    o.add_session_config_entry("session.intra_op.allow_spinning", "0")
    o.enable_cpu_mem_arena = o.enable_mem_pattern = False      # same speed, 0.9 GB at the peak instead of 1.7
    dml = ("DmlExecutionProvider", {"performance_preference": "high_performance", "device_filter": "gpu"})
    s = ort.InferenceSession(model, o, providers=[dml] if gpu else ["CPUExecutionProvider"])
    if gpu and s.get_providers()[0] != dml[0]:
        raise RuntimeError("no DirectX 12 graphics card")
    return lambda x: s.run(None, {"input": x})[0]


def open_model(ort, model: str):
    """(run, "gpu" or "cpu"). The graphics card is used when it is fast and gave the same answer as the CPU once. gpu.json counts tries that did not end well,
    also ones where the driver took the whole process down; after two the CPU is used until the engine is installed again."""
    import numpy as np
    note = os.path.join(os.path.dirname(model), "gpu.json")
    try:
        with open(note, encoding="utf-8") as f:
            seen = json.load(f)
    except (OSError, ValueError):
        seen = {}

    def write(**m):
        with open(note, "w", encoding="utf-8") as f:
            json.dump(m, f)
    if seen.get("fails", 0) < 2 and "DmlExecutionProvider" in ort.get_available_providers():
        write(ok=seen.get("ok", False), fails=seen.get("fails", 0) + 1)
        try:
            run, took = _session(ort, model, True), []
            x = (np.sin(np.arange(4 * DIM_F * DIM_T, dtype=np.float32) ** 1.3) * 3).reshape(1, 4, DIM_F, DIM_T)
            for _ in range(3):      # the first run also compiles the shaders
                t = time.perf_counter()
                y = run(x)
                took.append(time.perf_counter() - t)
            good = min(took) <= GPU_FAST
            if good and not seen.get("ok"):
                ref = _session(ort, model, False)(x)
                good = float(np.abs(y - ref).max()) <= 0.01 * float(np.abs(ref).max())      # NaN is not <= either
            if good:
                write(ok=True, fails=0)
                box = [run]

                def safe(x):
                    try:
                        return box[0](x)
                    except Exception:      # driver reset or out of video memory
                        box[0] = _session(ort, model, False)
                        return box[0](x)
                return safe, "gpu"
        except Exception:
            pass
    return _session(ort, model, False), "cpu"


def worker(site: str, model: str) -> None:
    """Commands come as JSON lines on stdin, results go to stdout; stdin closing (MuHae quit) ends the process."""
    say = lambda **m: os.write(1, (json.dumps(m) + "\n").encode())
    try:
        sys.path.insert(0, site)
        import numpy  # noqa: F401
        import onnxruntime as ort
        run, device = open_model(ort, model)
        say(device=device)
    except Exception as e:
        say(fatal=f"{type(e).__name__}: {e}"[:300])
        return
    separate = Separator(run)
    cond, now = threading.Condition(), {"job": 0, "song": None, "at": 0}

    def listen():   # started after the imports: DLLs that look at stdin while it is being read would hang
        with open(0, "rb") as f:
            for line in f:
                m = json.loads(line)
                with cond:
                    if "pcm" in m:
                        now["song"] = Song(m["pcm"], m["wav"], m["total"])
                    elif m.get("drop"):
                        now["song"] = None
                    now.update(job=m.get("job", now["job"]), at=m.get("at", now["at"]))
                    cond.notify()
        os._exit(0)
    threading.Thread(target=listen, daemon=True).start()
    while True:
        with cond:
            cond.wait_for(lambda: now["song"])
            job, song = now["job"], now["song"]
            i = next_seg(song.done, seg_count(song.total), now["at"])
            if i is None:
                now["song"] = None
                continue
        try:
            t = time.time()
            song.step(separate, i)
            took = time.time() - t
            say(job=job, seg=i, took=round(took, 3), wide=separate.wide)
            with cond:      # a seek or another song ends the rest
                at = now["at"]
                if reach(song.done, at * SEG + FADE, song.total) - at * SEG >= AHEAD:
                    cond.wait_for(lambda: now["at"] != at or now["song"] is not song, min(took if device == "gpu" else took / 3, 5))
        except Exception as e:
            with cond:
                if now["song"] is song:
                    now["song"] = None
            say(job=job, error=f"{type(e).__name__}: {e}"[:300])


# ---- jobs ----
class Job:
    def __init__(self, vid: str, total: int, at: int):
        self.vid, self.total, self.at, self.done, self.took, self.error, self.gone = vid, total, at, set(), None, None, False
        self.id = time.time_ns()

    @property
    def ready(self) -> bool:
        return len(self.done) == seg_count(self.total)


_cond = threading.Condition(threading.RLock())
_job: Job | None = None
_proc: subprocess.Popen | None = None
_timer: threading.Timer | None = None


def valid_id(vid: str) -> bool:
    return bool(re.fullmatch(r"[A-Za-z0-9_-]{11}", vid, re.A))


def _path(vid: str, ext: str) -> str:
    return os.path.join(DIR, "songs", vid.encode().hex() + ext)      # hex: video ids are case sensitive, Windows file names are not


def _rm(path: str) -> bool:
    for _ in range(20):      # the worker or a stream may have it open for a moment
        try:
            os.remove(path)
            return True
        except FileNotFoundError:
            return True
        except OSError:
            time.sleep(0.05)
    return False


def _rm_song(stem: str) -> None:
    if _rm(stem + ".wav"):      # a .wav without its .pcm counts as finished, so the .pcm goes last
        _rm(stem + ".pcm")


def tidy() -> None:
    """At startup: drop what an earlier run left unfinished."""
    d = os.path.join(DIR, "songs")
    os.makedirs(d, exist_ok=True)
    for f in os.listdir(d):
        if f.endswith(".pcm"):
            _rm_song(os.path.join(d, f[:-4]))
        elif f.endswith(".tmp"):
            _rm(os.path.join(d, f))
    shutil.rmtree(ENGINE() + ".tmp", ignore_errors=True)


def _finished_total(vid: str):
    """Samples of a finished song in the cache, or None."""
    if os.path.exists(_path(vid, ".pcm")):
        return None
    try:
        return (os.path.getsize(_path(vid, ".wav")) - HEAD) // FRAME
    except OSError:
        return None


def trim_cache(limit: int | None = None) -> None:
    """Delete the least recently used finished songs above the limit."""
    limit = MAX_CACHE if limit is None else limit
    d = os.path.join(DIR, "songs")
    with _cond:
        busy = os.path.basename(_path(_job.vid, ".wav")) if _job and not _job.ready else ""
        found = []
        for f in os.scandir(d) if os.path.isdir(d) else ():
            if f.name.endswith(".wav") and f.name != busy:
                st = os.stat(f.path)
                found.append((st.st_mtime, st.st_size, f.path))
        size = sum(x[1] for x in found)
        for _, n, p in sorted(found):
            if size <= limit:
                break
            if _rm(p):
                size -= n


def _worker_cmd() -> list[str]:
    exe = [sys.executable] if muhae_paths.FROZEN else [sys.executable, os.path.join(muhae_paths.ROOT, "webview_app.py")]
    return exe + ["--karaoke-worker", os.path.join(ENGINE(), "site"), os.path.join(ENGINE(), "model.onnx")]


def warm() -> None:
    """Start the worker while the song is still being read, so the model is loaded by the time it is needed."""
    with _cond:
        if installed() and (_proc is None or _proc.poll() is not None):
            try:
                _spawn()
            except OSError:
                return      # start() tries again and reports it
            _idle()


def _spawn() -> None:
    global _proc
    _proc = subprocess.Popen(_worker_cmd(), stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                             creationflags=subprocess.CREATE_NO_WINDOW | subprocess.BELOW_NORMAL_PRIORITY_CLASS)
    threading.Thread(target=_listen, args=(_proc,), daemon=True).start()


def _send(**m) -> None:
    if _proc is None or _proc.poll() is not None:
        if "pcm" not in m:
            return
        _spawn()
    try:
        _proc.stdin.write((json.dumps(m) + "\n").encode())
        _proc.stdin.flush()
    except OSError:
        pass      # it died: _listen reports that


def _fail(job: Job, why: str) -> None:
    logger.warning("karaoke failed: %s", why)
    job.error, job.gone = why, True
    _rm_song(_path(job.vid, ""))


def _listen(proc) -> None:
    global _proc
    fatal = ""
    for line in proc.stdout:
        try:
            m = json.loads(line)
        except ValueError:
            continue
        with _cond:
            fatal = m.get("fatal", fatal)
            if "device" in m:
                _inst["device"] = m["device"]
                logger.info("karaoke engine runs on the %s", m["device"])
            job = _job
            if not job or job.id != m.get("job") or job.gone:
                continue
            if "error" in m:
                logger.warning("karaoke worker: %s", m["error"])
                _fail(job, "The disk is full" if "Errno 28" in m["error"] else "This song could not be separated")
            else:
                if not job.done:
                    logger.info("karaoke: %s, %.1f s per block", "left and right apart" if m.get("wide") else "middle only (slow PC)", m["took"])
                job.done.add(m["seg"])
                job.took = m["took"] if job.took is None else job.took * 0.7 + m["took"] * 0.3
                if job.ready:
                    _rm(_path(job.vid, ".pcm"))
                    trim_cache()
                    _idle()
            _cond.notify_all()
    with _cond:
        if _proc is proc:
            _proc = None
            if _job and not _job.ready and not _job.gone:
                logger.warning("karaoke worker ended: %s", fatal or proc.poll())
                _fail(_job, "The karaoke engine could not start. Remove it and install it again." if fatal else "The karaoke engine stopped unexpectedly")
        _cond.notify_all()


def _idle() -> None:
    """Close the worker (and free its memory) when nothing has needed it for a while."""
    global _timer
    if _timer:
        _timer.cancel()

    def close():
        global _proc
        with _cond:
            if _timer is me and _proc and (not _job or _job.ready or _job.gone):
                p, _proc = _proc, None
                p.stdin.close()
    me = _timer = threading.Timer(IDLE, close)
    me.daemon = True
    me.start()


def _kill_worker() -> None:
    global _proc
    with _cond:
        p, _proc = _proc, None
    if p:
        p.kill()
        p.wait(10)


def _drop() -> None:
    """Forget the current song; its files go too unless it is finished."""
    global _job
    job, _job = _job, None
    if job and not job.ready and not job.gone:
        job.gone = True
        _send(drop=True)
        _rm_song(_path(job.vid, ""))
        _idle()
    _cond.notify_all()


def _aim(job: Job, x: int) -> None:
    i = seg_at(max(0, min(x, job.total - 1)))
    if i != job.at and not job.ready:
        job.at = i
        _send(at=i)


def start(vid: str, tmp: str, total: int, at: float) -> None:
    global _job
    with _cond:
        _drop()
        os.makedirs(os.path.join(DIR, "songs"), exist_ok=True)
        _rm_song(_path(vid, ""))
        os.replace(tmp, _path(vid, ".pcm"))
        try:
            with open(_path(vid, ".wav"), "wb") as f:
                f.write(wav_header(total))
                with open(_path(vid, ".pcm"), "rb") as p:
                    raw = p.read(PROBE * 4)
                f.write(b"".join(raw[i:i + 4] + bytes(4) for i in range(0, len(raw), 4)))
                f.truncate(HEAD + total * FRAME)
            _job = Job(vid, total, seg_at(max(0, min(int(at * SR), total - 1))))
            _send(job=_job.id, pcm=_path(vid, ".pcm"), wav=_path(vid, ".wav"), total=total, at=_job.at)
        except OSError:      # disk full, or the worker could not be started
            _job = None
            _rm_song(_path(vid, ""))
            raise


def state(vid: str, at: float | None = None) -> dict:
    out = {"state": "none", "done": 0.0, "ahead": 0.0, "duration": 0.0, "eta": None, "error": None}
    x = int((at or 0) * SR)
    with _cond:
        job = _job if _job and _job.vid == vid else None
        if job and job.error:
            return {**out, "state": "error", "error": job.error}
        if job and not job.ready:
            if at is not None:
                _aim(job, x)
            n = seg_count(job.total)
            return {**out, "state": "working", "done": round(len(job.done) / n, 4), "ahead": round(max(0, reach(job.done, x, job.total) - x) / SR, 3),
                    "duration": round(job.total / SR, 3), "eta": None if job.took is None else round((n - len(job.done)) * job.took, 1)}
        total = _finished_total(vid)
    if total is None:
        return out
    return {**out, "state": "ready", "done": 1.0, "ahead": round(max(0, total - x) / SR, 3), "duration": round(total / SR, 3), "eta": 0}


def stop(vid: str) -> None:
    with _cond:
        if _job and _job.vid == vid:
            _drop()


def clear_cache() -> None:
    with _cond:
        _drop()
        trim_cache(0)


def _hung_up(sock) -> bool:
    try:
        return bool(sock) and bool(select.select([sock], [], [], 0)[0]) and sock.recv(1, socket.MSG_PEEK) == b""
    except OSError:
        return True


def stream(vid: str, job: Job | None, pos: int, end: int, sock=None):
    """Bytes [pos, end) of the WAV, waiting for the parts that are not made yet. job is None for a finished song."""
    while pos < end:
        stop_at = end
        if job:
            x = max(0, pos - HEAD) // FRAME
            with _cond:
                while (upto := max(reach(job.done, x, job.total), min(PROBE, job.total))) <= x and not job.gone:
                    if _hung_up(sock):
                        return
                    _cond.wait(0.25)
                if job.gone:
                    return
            stop_at = min(end, HEAD + upto * FRAME)
        try:
            with open(_path(vid, ".wav"), "rb") as f:      # opened per block, so that the file can be deleted meanwhile
                f.seek(pos)
                data = f.read(min(stop_at - pos, 256 * 1024))
        except OSError:
            return
        if not data:
            return
        pos += len(data)
        yield data


# ---- engine download ----
def ENGINE() -> str:
    return os.path.join(DIR, "engine")


TAG = hashlib.sha256("".join(f[2] for f in FILES).encode()).hexdigest()[:16]      # changes with the pinned files: an app update that needs others asks to install again
_inst = {"on": False, "done": 0, "error": None, "device": None}      # device: "gpu" or "cpu" once the worker has started
_cancel = threading.Event()
_thread: threading.Thread | None = None


def _info() -> dict:
    try:
        with open(os.path.join(ENGINE(), "ok.json"), encoding="utf-8") as f:
            d = json.load(f)
        return d if d.get("tag") == TAG else {}
    except (OSError, ValueError):
        return {}


def installed() -> bool:
    return SUPPORTED and bool(_info())


def status() -> dict:
    from muhae.care import _dir_size
    on = _inst["on"]      # read before the files: an install that ends in between must not look cancelled
    info, total = _info(), sum(f[1] for f in FILES)
    done = total if info else min(_inst["done"], total)
    return {"supported": SUPPORTED, "installed": SUPPORTED and bool(info), "installing": on, "progress": round(done / total, 4), "done_bytes": done, "total_bytes": total,
            "error": _inst["error"] if SUPPORTED else "Karaoke needs 64-bit Windows and Python 3.14", "model": MODEL, "device": _inst["device"], "disk_bytes": info.get("bytes", 0), "cache_bytes": _dir_size(os.path.join(DIR, "songs"))}


def _check_cancel() -> None:
    if _cancel.is_set():
        raise Problem("")


def fetch(url: str, path: str, size: int, sha: str, before: int = 0) -> None:
    """Download into path, continuing a partial file; only a file with the right hash stays."""
    import requests
    h, have = hashlib.sha256(), 0
    if os.path.exists(path):
        with open(path, "rb") as f:
            while b := f.read(1 << 20):
                h.update(b)
                have += len(b)
    if have != size or h.hexdigest() != sha:
        if have >= size:
            h, have = hashlib.sha256(), 0
        head = {"User-Agent": "Mozilla/5.0", "Accept-Encoding": "identity", **({"Range": f"bytes={have}-"} if have else {})}
        with requests.get(url, headers=head, stream=True, timeout=(10, 15)) as r:
            r.raise_for_status()
            if have and r.status_code != 206:
                h, have = hashlib.sha256(), 0
            with open(path, "ab" if have else "wb") as f:
                for b in r.iter_content(128 * 1024):
                    _check_cancel()
                    f.write(b)
                    h.update(b)
                    have += len(b)
                    _inst["done"] = before + have
                    if have > size:
                        break
        if have < size:
            raise ConnectionError("incomplete download")
        if have != size or h.hexdigest() != sha:
            _rm(path)
            raise Problem("A downloaded file was damaged and was deleted. Try again.")
    _inst["done"] = before + size


def unpack(whl: str, site: str) -> None:
    root = os.path.abspath(site)
    with zipfile.ZipFile(whl) as z:
        for i in z.infolist():
            _check_cancel()
            name = i.filename
            if ".data/" in name:      # the VC++ wheel: only the two DLLs that onnxruntime needs, next to it
                if not re.search(r"\.data/data/msvcp140(_1)?\.dll$", name):
                    continue
                name = "onnxruntime/capi/" + name.rsplit("/", 1)[1]
            if i.is_dir() or "/tests/" in name:
                continue
            to = os.path.abspath(os.path.join(root, name))
            if not to.startswith(root + os.sep):
                raise Problem("A downloaded file was damaged and was deleted. Try again.")
            os.makedirs(os.path.dirname(to), exist_ok=True)
            with z.open(i) as src, open(to, "wb") as dst:
                shutil.copyfileobj(src, dst)


def _install() -> None:
    from muhae.care import _dir_size
    import requests
    dl, tmp = os.path.join(DIR, "download"), ENGINE() + ".tmp"
    try:
        os.makedirs(dl, exist_ok=True)
        total = sum(f[1] for f in FILES)
        if shutil.disk_usage(DIR).free < total * 3:
            raise OSError(28, "disk full")
        old, new = os.path.join(ENGINE(), "model.onnx"), os.path.join(dl, "model.onnx")
        if os.path.exists(old) and not os.path.exists(new):
            shutil.copyfile(old, new)      # an update of the engine keeps the model; fetch() checks it
        before = 0
        for name, size, sha, url in FILES:
            fetch(url, os.path.join(dl, name), size, sha, before)
            before += size
        shutil.rmtree(tmp, ignore_errors=True)
        for name, *_ in FILES:
            if name.endswith(".whl"):
                unpack(os.path.join(dl, name), os.path.join(tmp, "site"))
        os.replace(os.path.join(dl, "model.onnx"), os.path.join(tmp, "model.onnx"))
        with open(os.path.join(tmp, "ok.json"), "w", encoding="utf-8") as f:
            json.dump({"tag": TAG, "bytes": _dir_size(tmp)}, f)
        _check_cancel()
        _kill_worker()
        shutil.rmtree(ENGINE(), ignore_errors=True)
        for n in range(20):
            try:
                os.replace(tmp, ENGINE())
                break
            except PermissionError:      # antivirus still scanning the new files
                if n == 19:
                    raise
                time.sleep(0.25)
        shutil.rmtree(dl, ignore_errors=True)
    except Exception as e:
        shutil.rmtree(tmp, ignore_errors=True)
        if _cancel.is_set():
            shutil.rmtree(dl, ignore_errors=True)
            _inst["done"] = 0
        else:
            logger.warning("karaoke install failed: %s", e)
            if isinstance(e, Problem):
                why = str(e)
            elif isinstance(e, requests.HTTPError):
                why = "The download server refused the request. Try again later."
            elif isinstance(e, (requests.RequestException, ConnectionError)):
                why = "Could not download. Check your internet connection and try again."
            elif getattr(e, "errno", 0) == 28 or getattr(e, "winerror", 0) == 112:
                why = "Not enough free disk space (about 300 MB is needed)"
            else:
                why = "The karaoke engine could not be installed. Try again."
            _inst["error"] = why
    finally:
        _inst["on"] = False


def install() -> None:
    global _thread
    with _cond:
        if _inst["on"] or installed() or not SUPPORTED:
            return
        _cancel.clear()
        _inst.update(on=True, done=0, error=None)
        _thread = threading.Thread(target=_install, daemon=True)
        _thread.start()


def cancel() -> None:
    _cancel.set()
    if _thread:
        _thread.join(3)


def remove() -> None:
    cancel()
    with _cond:
        _drop()
    _kill_worker()
    _rm(os.path.join(ENGINE(), "ok.json"))
    shutil.rmtree(ENGINE(), ignore_errors=True)
    shutil.rmtree(os.path.join(DIR, "download"), ignore_errors=True)
    _inst.update(done=0, error=None)


def register_routes(app) -> None:
    from flask import Response, jsonify, request
    tidy()
    base = "/api/muhae/karaoke/"

    def bad(why: str, code: int):
        return jsonify({"error": why}), code

    def guard(vid: str = ""):
        """Other websites can send plain POSTs to this port; browsers mark those with a foreign Origin."""
        if request.method == "POST" and request.headers.get("Origin", request.host_url.rstrip("/")) != request.host_url.rstrip("/"):
            return bad("Not allowed", 403)
        return bad("Invalid video id", 400) if vid and not valid_id(vid) else None

    def at() -> float | None:
        v = request.args.get("at", type=float)
        return v if v is not None and 0 <= v <= MAX_SECONDS else None

    @app.route(base + "status")
    def api_karaoke_status():
        return jsonify(status())

    @app.route(base + "<any(install, cancel, remove, 'clear-cache'):what>", methods=["POST"])
    def api_karaoke_do(what):
        no = guard()
        if no:
            return no
        {"install": install, "cancel": cancel, "remove": remove, "clear-cache": clear_cache}[what]()
        return jsonify(status())

    @app.route(base + "prepare/<vid>", methods=["POST"])
    def api_karaoke_prepare(vid):
        size, why = request.content_length or 0, guard(vid)
        if not why and size > MAX_SECONDS * SR * 4:
            why = bad("Karaoke works with songs of up to 15 minutes", 413)
        elif not why and (not size or size % 4):
            why = bad("Send the song as 16-bit stereo PCM", 400)
        elif not why and not installed():
            why = bad("The karaoke engine is not installed", 409)
        tmp = None
        try:
            if not why and state(vid, at())["state"] not in ("working", "ready"):
                os.makedirs(os.path.join(DIR, "songs"), exist_ok=True)
                tmp = _path(vid, f".{time.time_ns()}.tmp")
            left = min(size, 4 * MAX_SECONDS * SR * 4)      # read the body even when it is not needed, or the browser reports a network error instead of the answer
            with open(tmp or os.devnull, "wb") as f:
                while left and (b := request.stream.read(min(left, 1 << 20))):
                    f.write(b)
                    left -= len(b)
            if why:
                return why
            if tmp:
                if left:
                    return bad("The upload was cut off", 400)
                start(vid, tmp, size // 4, at() or 0)
            return jsonify(state(vid, at()))
        except OSError as e:
            logger.warning("karaoke prepare: %s", e)
            full = e.errno == 28 or getattr(e, "winerror", 0) == 112
            return bad("The disk is full" if full else "The song could not be saved for karaoke", 507 if full else 500)
        finally:
            if tmp:
                _rm(tmp)

    @app.route(base + "state/<vid>")
    def api_karaoke_state(vid):
        no = guard(vid)
        if no:
            return no
        s = state(vid, at())
        if s["state"] == "none":
            warm()
        return jsonify(s)

    @app.route(base + "stop/<vid>", methods=["POST"])
    def api_karaoke_stop(vid):
        no = guard(vid)
        if no:
            return no
        stop(vid)
        return jsonify(state(vid))

    @app.route(base + "stream/<vid>")
    def api_karaoke_stream(vid):
        no = guard(vid)
        if no:
            return no
        with _cond:
            job = _job if _job and _job.vid == vid and not _job.ready and not _job.gone else None
            total = job.total if job else _finished_total(vid)
            if total is None:
                return bad("This song is not prepared for karaoke", 404)
            size = HEAD + total * FRAME
            head = {"Accept-Ranges": "bytes", "Content-Type": "audio/wav", "Cache-Control": "no-store"}
            pos, end, code = 0, size, 200
            if request.range and request.range.units == "bytes" and len(request.range.ranges) == 1:
                r = request.range.range_for_length(size)
                if not r:
                    return Response(status=416, headers={"Content-Range": f"bytes */{size}"})
                (pos, end), code = r, 206
                head["Content-Range"] = f"bytes {pos}-{end - 1}/{size}"
            if job and pos > HEAD:      # opening the file says nothing about where it will play
                _aim(job, max(0, pos - HEAD) // FRAME)
            elif not job:
                try:
                    os.utime(_path(vid, ".wav"))      # most recently used
                except OSError:
                    pass
        head["Content-Length"] = str(end - pos)
        body = () if request.method == "HEAD" else stream(vid, job, pos, end, request.environ.get("werkzeug.socket"))
        return Response(body, status=code, headers=head, direct_passthrough=True)
