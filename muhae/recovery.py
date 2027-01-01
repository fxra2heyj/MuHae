"""Crash-loop detection, safe mode, self-healing of data files, rolling backups and the /recovery routes.

State lives in DATA_DIR/recovery.json (shared by the desktop shell and the backend, which can be two processes).
Page-side actions (reset session ...) are queued as 'pending' and applied by static/js/recovery.js before the app scripts run,
so they work even when the page is frozen and the user has to restart the app first."""
from __future__ import annotations

import contextlib
import glob
import json
import logging
import os
import shutil
import threading
import time

from muhae import paths as muhae_paths

logger = logging.getLogger("MuHae.recovery")
D = muhae_paths.DATA_DIR
STATE_FILE = os.path.join(D, "recovery.json")
BACKUP_DIR = os.path.join(D, "backups")
KEEP = 3                 # backups kept
LOOP_N = 3               # failed starts in a row (within LOOP_WINDOW seconds) that trigger safe mode
LOOP_WINDOW = 1800
HEALTHY_S = 60           # a run that was ready and lived this long is fine even if it was killed
QUICK_S = 5              # a clean exit this soon after start is the user changing their mind, not a failure
PLAYLISTS = os.path.join(D, "muhae_local_playlists.json")
TASTE = os.path.join(D, "muhae_user_taste.json")
HIDDEN = os.path.join(D, "muhae_hidden.json")
JS_ACTIONS = ("reset_session", "reset_appearance", "restore", "factory")
FACTORY_FILES = [PLAYLISTS, TASTE, HIDDEN, os.path.join(D, "muhae_google_auth.json"), os.path.join(D, "account.json"),
                 os.path.join(D, "muhae_discord_rpc.json"), os.path.join(D, "lyrics_translate.json"),
                 os.path.join(D, "desktop.json"), os.path.join(D, "window.json"),
                 os.path.join(D, "listenbrainz.json"), os.path.join(D, "listenbrainz_queue.json"), os.path.join(D, "spotify.json")]


# ---------------------------------------------------------------- state file
@contextlib.contextmanager
def _lock():
    lk, t0 = STATE_FILE + ".lock", time.time()
    while True:
        try:
            os.close(os.open(lk, os.O_CREAT | os.O_EXCL))
            break
        except FileExistsError:
            with contextlib.suppress(OSError):
                if time.time() - os.path.getmtime(lk) > 5:
                    os.remove(lk)
                    continue
            if time.time() - t0 > 2:        # shortcut: proceed unlocked rather than hang the app on a stuck lock
                break
            time.sleep(0.02)
        except OSError:
            break
    try:
        yield
    finally:
        with contextlib.suppress(OSError):
            os.remove(lk)


def _blank() -> dict:
    return {"runs": [], "bad": [], "pending": {}, "safe": False}


def _read() -> dict:
    try:
        with open(STATE_FILE, encoding="utf-8") as f:
            d = json.load(f)
        if isinstance(d, dict) and isinstance(d.get("runs"), list):
            return {**_blank(), **d}
    except FileNotFoundError:
        pass
    except Exception:
        quarantine(STATE_FILE)
    return _blank()


def _write(st: dict) -> None:
    tmp = STATE_FILE + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(st, f)
    os.replace(tmp, STATE_FILE)


def update(fn):
    """Read-modify-write under a lock; returns the new state."""
    with _lock():
        st = _read()
        fn(st)
        with contextlib.suppress(OSError):
            _write(st)
        return st


def state() -> dict:
    return _read()


def safe_mode() -> bool:
    return os.environ.get("MUHAE_SAFE") == "1" or bool(_read().get("safe"))


# ---------------------------------------------------------------- run bookkeeping
def run_failed(r: dict, now: float | None = None) -> bool:
    if r.get("frozen"):
        return True
    lived = (r.get("t_hb") or r["ts"]) - r["ts"]
    if r.get("clean"):
        return not r.get("ready") and lived >= QUICK_S
    return not (r.get("ready") and (r.get("t_hb") or 0) - (r.get("t_ready") or 0) >= HEALTHY_S)


def _add_bad(st: dict, vid) -> None:
    if vid and isinstance(vid, str) and vid not in st["bad"]:
        st["bad"] = (st["bad"] + [vid])[-100:]


def begin_start(force_safe: bool = False) -> dict:
    """Call once per app start (shell, or the backend when it runs alone). Returns the new state."""
    heal()
    now = time.time()
    out = {}

    def f(st):
        runs = st["runs"]
        if runs and run_failed(runs[-1]) and runs[-1].get("restoring"):
            _add_bad(st, runs[-1]["restoring"])            # the song that was being restored when the last run died
        fails = []
        for r in reversed(runs):
            if not run_failed(r):
                break
            fails.append(r)
        fails = [r for r in fails if now - r["ts"] < LOOP_WINDOW]
        if force_safe:
            st["safe"], st["why"] = True, "flag"
        elif len(fails) >= LOOP_N and not st.get("safe"):
            st["safe"], st["why"] = True, "loop"
        if len(fails) >= 2 and all(not r.get("hb_seen") for r in fails[:2]):    # the page never even loaded twice: suspect the browser profile
            st["pending"]["clear_webview"] = 1
        runs.append({"id": f"{int(now * 1000):x}", "ts": now, "ready": False, "clean": False, "pid": os.getpid()})
        st["runs"] = runs[-12:]
        out.update(st)
    update(f)
    return out


def _cur(st: dict) -> dict | None:
    return st["runs"][-1] if st["runs"] else None


def mark_clean() -> None:
    def f(st):
        r = _cur(st)
        if r:
            r["clean"] = True
            r["t_hb"] = max(r.get("t_hb") or 0, time.time())
    update(f)


def mark_frozen(restoring_to_bad: bool = True) -> None:
    def f(st):
        r = _cur(st)
        if r:
            r["frozen"] = True
            if restoring_to_bad:
                _add_bad(st, r.get("restoring"))
    update(f)


def mark_ready() -> None:
    def f(st):
        r = _cur(st)
        if r:
            r.update(ready=True, frozen=False, t_ready=time.time(), restoring=None)
            r["t_hb"] = max(r.get("t_hb") or 0, r["t_ready"])
    update(f)


_hb = {"t": 0.0, "gen": "", "booted": False, "persisted": 0.0}


def heartbeat(gen: str, booted: bool) -> None:
    now = _hb["t"] = time.time()
    _hb["gen"], _hb["booted"] = gen, booted
    if now - _hb["persisted"] > 30 or not _hb["persisted"]:
        _hb["persisted"] = now

        def f(st):
            r = _cur(st)
            if r:
                r["t_hb"], r["hb_seen"] = now, True
        update(f)


def note_restoring(vid: str) -> None:
    update(lambda st: _cur(st) and _cur(st).update(restoring=str(vid)[:64]))


# ---------------------------------------------------------------- files: quarantine, heal, backups
def quarantine(path: str) -> str | None:
    """Move a damaged file aside as <name>.corrupt-<ts> (keeps the last 3 per file)."""
    if not os.path.exists(path):
        return None
    dst = f"{path}.corrupt-{time.strftime('%Y%m%d-%H%M%S')}"
    try:
        os.replace(path, dst)
    except OSError:
        return None
    for old in sorted(glob.glob(path + ".corrupt-*"))[:-3]:
        with contextlib.suppress(OSError):
            os.remove(old)
    return dst


def _json_ok(path: str, kind) -> bool:
    try:
        with open(path, encoding="utf-8") as f:
            return isinstance(json.load(f), kind)
    except Exception:
        return False


def list_backups() -> list[dict]:
    out = []
    for name in sorted(os.listdir(BACKUP_DIR), reverse=True) if os.path.isdir(BACKUP_DIR) else []:
        p = os.path.join(BACKUP_DIR, name)
        if os.path.isfile(os.path.join(p, "ls.json")):
            out.append({"name": name, "label": f"{name[:4]}-{name[4:6]}-{name[6:8]} {name[9:11]}:{name[11:13]}:{name[13:15]}",
                        "files": sorted(os.listdir(p)), "bytes": sum(os.path.getsize(os.path.join(p, x)) for x in os.listdir(p))})
    return out


def load_backup(name: str | None = None) -> dict | None:
    """ls map of a backup (newest valid one when name is None)."""
    for b in list_backups():
        if name and b["name"] != name:
            continue
        try:
            with open(os.path.join(BACKUP_DIR, b["name"], "ls.json"), encoding="utf-8") as f:
                d = json.load(f)
            if isinstance(d, dict):
                return d
        except Exception:
            continue
    return None


def _restore_file(path: str, backup_name: str | None = None) -> bool:
    for b in list_backups():
        if backup_name and b["name"] != backup_name:
            continue
        src = os.path.join(BACKUP_DIR, b["name"], os.path.basename(path))
        if os.path.isfile(src) and _json_ok(src, (list, dict)):
            shutil.copyfile(src, path)
            return True
    return False


def heal() -> list[str]:
    """Validate the JSON data files; damaged ones are quarantined and restored from the newest good backup."""
    healed = []
    for path, kind in ((PLAYLISTS, list), (TASTE, dict), (HIDDEN, dict), (os.path.join(D, "window.json"), dict), (os.path.join(D, "desktop.json"), dict),
                       (os.path.join(D, "lyrics_translate.json"), dict)):
        if os.path.exists(path) and not _json_ok(path, kind):
            quarantine(path)
            restored = _restore_file(path) if path in (PLAYLISTS, TASTE, HIDDEN) else False
            healed.append(os.path.basename(path) + (" (restored from backup)" if restored else " (reset)"))
    for path in glob.glob(os.path.join(D, "cache_*.json")):
        if not _json_ok(path, dict):
            with contextlib.suppress(OSError):
                os.remove(path)
            healed.append(os.path.basename(path) + " (cache rebuilt)")
    if healed:
        logger.warning("self-heal: %s", healed)
        update(lambda st: st.setdefault("healed", []).extend(healed))
    return healed


def fix_geometry(data: dict, mons: list) -> dict:
    """window.json: drop saved rects that are not 4 sane numbers or that show less than 120x80 px on every monitor (mons = work areas l,t,r,b)."""
    out = {}
    for key, e in (data or {}).items():
        if not isinstance(e, dict):
            continue
        e = dict(e)
        r = e.get("rect")
        ok = isinstance(r, list) and len(r) == 4 and all(isinstance(v, (int, float)) and not isinstance(v, bool) and abs(v) < 1e6 for v in r) and 200 <= r[2] <= 20000 and 200 <= r[3] <= 20000
        if ok and mons:
            x, y, w, h = r
            ok = any(min(x + w, m[2]) - max(x, m[0]) >= 120 and min(y + h, m[3]) - max(y, m[1]) >= 80 for m in mons)
        if not ok:
            e.pop("rect", None)
        out[key] = e
    return out


def _ls_valid(ls) -> bool:
    if not isinstance(ls, dict) or len(ls) > 200:
        return False
    for k, v in ls.items():
        if not isinstance(v, str) or not (k.startswith("muhae.") or k.startswith("mh.")):
            return False
    try:
        s = json.loads(ls["muhae.settings"]) if "muhae.settings" in ls else {}
        q = json.loads(ls["muhae.session"]) if "muhae.session" in ls else {}
    except Exception:
        return False
    return isinstance(s, dict) and isinstance(q, dict) and (not q or isinstance(q.get("queue"), list))


def snapshot(ls: dict) -> bool:
    """Store a known-good copy of the page's localStorage plus playlists/taste; keep the newest KEEP."""
    if not _ls_valid(ls) or sum(len(v) for v in ls.values()) > 2_000_000:
        return False
    os.makedirs(BACKUP_DIR, exist_ok=True)
    bks = list_backups()
    name = time.strftime("%Y%m%d-%H%M%S")
    if bks and time.time() - os.path.getmtime(os.path.join(BACKUP_DIR, bks[0]["name"], "ls.json")) < 120:
        shutil.rmtree(os.path.join(BACKUP_DIR, bks[0]["name"]), ignore_errors=True)    # too close to the last one: replace it
    p = os.path.join(BACKUP_DIR, name)
    os.makedirs(p, exist_ok=True)
    with open(os.path.join(p, "ls.json"), "w", encoding="utf-8") as f:
        json.dump(ls, f)
    for src, kind in ((PLAYLISTS, list), (TASTE, dict), (HIDDEN, dict)):
        if _json_ok(src, kind):
            shutil.copyfile(src, os.path.join(p, os.path.basename(src)))
    for b in list_backups()[KEEP:]:
        shutil.rmtree(os.path.join(BACKUP_DIR, b["name"]), ignore_errors=True)
    return True


# ---------------------------------------------------------------- actions
def _clear_caches() -> int:
    n = 0
    shutil.rmtree(os.path.join(D, "lyrics_cache"), ignore_errors=True)
    os.makedirs(os.path.join(D, "lyrics_cache"), exist_ok=True)
    for p in glob.glob(os.path.join(D, "cache_*.json")):
        with contextlib.suppress(OSError):
            os.remove(p)
            n += 1
    return n


def do_action(name: str, arg: str | None = None) -> dict:
    """Returns {ok, restart}: restart = needs the desktop shell to restart (WebView2 profile work happens while it is stopped)."""
    restart = False
    if name == "safe_on":
        update(lambda st: st.update(safe=True, why="manual"))
    elif name == "safe_off":
        update(lambda st: st.update(safe=False, runs=[r for r in st["runs"] if not run_failed(r)][-3:]))
    elif name in ("reset_session", "reset_appearance"):
        def f(st):
            st["pending"][name] = 1
            if name == "reset_session" and _cur(st):
                _add_bad(st, _cur(st).get("restoring"))
        update(f)
    elif name == "clear_caches":
        _clear_caches()
        update(lambda st: st["pending"].update(clear_webview_cache=1))
        restart = True
    elif name == "restore_backup":
        if not arg or not any(b["name"] == arg for b in list_backups()):
            return {"ok": False, "error": "Unknown backup"}
        for p in (PLAYLISTS, TASTE, HIDDEN):
            _restore_file(p, arg)
        update(lambda st: st["pending"].update(restore=arg))
    elif name == "factory_reset":
        for p in FACTORY_FILES:
            with contextlib.suppress(OSError):
                os.remove(p)
        _clear_caches()
        update(lambda st: st.update(bad=[], safe=False, runs=[], pending={"factory": 1, "clear_webview": 1}))
        restart = True
    else:
        return {"ok": False, "error": "Unknown action"}
    return {"ok": True, "restart": restart}


def apply_shell_pending(webview_dir: str) -> list[str]:
    """Shell start, before WebView2 runs: clear its profile / caches when queued. Returns what was done."""
    done = []

    def f(st):
        pend = st["pending"]
        if pend.pop("clear_webview", None):
            shutil.rmtree(os.path.join(webview_dir), ignore_errors=True)
            st["import_ls"] = True                      # localStorage backup is replayed into the fresh profile by recovery.js
            done.append("clear_webview")
        if pend.pop("clear_webview_cache", None):
            for sub in ("Cache", "Code Cache", "GPUCache", "DawnCache", "GrShaderCache", "ShaderCache"):
                for base in (os.path.join(webview_dir, "EBWebView", "Default"), os.path.join(webview_dir, "EBWebView")):
                    shutil.rmtree(os.path.join(base, sub), ignore_errors=True)
            done.append("clear_webview_cache")
    update(f)
    return done


def head_js() -> str:
    """static/js/recovery.js, inlined in <head> (no extra request on the critical path)."""
    with open(os.path.join(muhae_paths.RES_DIR, "static", "js", "recovery.js"), encoding="utf-8") as f:
        return f.read()


def boot_config() -> dict:
    """Injected into index.html as window.__MH_BOOT. Consumes the queued page-side actions."""
    out = {"safe": False, "why": "", "bad": [], "actions": [], "healed": [], "restore": None, "import": None,
           "freeze": os.environ.get("MUHAE_TEST_FREEZE_ON_RESTORE") == "1"}

    def f(st):
        out["safe"] = os.environ.get("MUHAE_SAFE") == "1" or bool(st.get("safe"))
        out["why"] = st.get("why", "") if out["safe"] else ""
        out["bad"] = list(st["bad"])
        pend = st["pending"]
        popped = {a: pend.pop(a, None) for a in JS_ACTIONS}
        out["actions"] = [a for a, v in popped.items() if v]
        if isinstance(popped["restore"], str):
            out["import"] = load_backup(popped["restore"])      # replaces every muhae.* key (action 'restore')
        out["healed"], st["healed"] = st.get("healed", []), []
        if st.pop("import_ls", None):
            out["import"] = out["import"] or load_backup()
    st0 = _read()
    if st0["pending"] or st0.get("healed") or st0.get("import_ls"):
        update(f)
    else:
        f(st0)
    return out


# ---------------------------------------------------------------- routes
def register_routes(app) -> None:
    from flask import jsonify, request, send_from_directory

    def _json_only():
        return None if request.is_json else (jsonify({"success": False}), 415)      # JSON POST forces a CORS preflight: other sites cannot call this

    @app.route("/recovery")
    def recovery_page():
        r = send_from_directory(os.path.join(muhae_paths.RES_DIR, "static"), "recovery.html")
        r.headers["Cache-Control"] = "no-store"
        return r

    @app.route("/api/muhae/health/hb")
    def health_hb():
        heartbeat(request.args.get("g", "")[:32], request.args.get("b") == "1")
        return ("", 204)

    @app.route("/api/muhae/health/state")
    def health_state():
        r = _cur(_read()) or {}
        return jsonify({"hb_age": (time.time() - _hb["t"]) if _hb["t"] else None, "gen": _hb["gen"], "booted": _hb["booted"],
                        "ready": bool(r.get("ready")), "safe": safe_mode(), "run": r.get("id")})

    @app.route("/api/muhae/health/ready", methods=["POST"])
    def health_ready():
        mark_ready()
        return jsonify({"success": True})

    @app.route("/api/muhae/recovery/restoring", methods=["POST"])
    def recovery_restoring():
        note_restoring(request.get_data(as_text=True))
        return ("", 204)

    @app.route("/api/muhae/recovery/snapshot", methods=["POST"])
    def recovery_snapshot():
        bad = _json_only()
        if bad:
            return bad
        try:
            return jsonify({"success": snapshot((request.get_json(silent=True) or {}).get("ls"))})
        except OSError as e:
            return jsonify({"success": False, "error": str(e)}), 500

    @app.route("/api/muhae/recovery/backup")
    def recovery_backup():
        ls = load_backup(request.args.get("name") or None)
        return jsonify({"success": ls is not None, "ls": ls})

    @app.route("/api/muhae/recovery/corrupt", methods=["POST"])
    def recovery_corrupt():
        d = request.get_json(silent=True, force=True) or {}
        key = "".join(c for c in str(d.get("key", "")) if c.isalnum() or c in "._-")[:40] or "unknown"
        p = os.path.join(D, f"localstorage-{key}.txt")
        with contextlib.suppress(OSError):
            with open(p, "w", encoding="utf-8") as f:
                f.write(str(d.get("raw", ""))[:300000])
            quarantine(p)
        return ("", 204)

    @app.route("/api/muhae/recovery/info")
    def recovery_info():
        st = _read()
        return jsonify({"success": True, "safe": safe_mode(), "why": st.get("why", ""), "bad": st["bad"], "backups": list_backups(),
                        "runs": [{k: r.get(k) for k in ("id", "ts", "ready", "clean", "frozen", "t_hb")} for r in st["runs"]],
                        "pending": st["pending"]})

    @app.route("/api/muhae/recovery/action", methods=["POST"])
    def recovery_action():
        bad = _json_only()
        if bad:
            return bad
        d = request.get_json(silent=True) or {}
        r = do_action(str(d.get("action", "")), d.get("arg"))
        return jsonify({"success": r["ok"], **r}), (200 if r["ok"] else 400)
