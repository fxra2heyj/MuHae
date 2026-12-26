"""Recovery system tests (deterministic, headless Chrome + the real backend, own ports, throw-away data dirs).
Usage: python tests/test_recovery.py [freeze_reload freeze_safe corrupt loop geometry page actions]   (default: all)"""
import glob
import importlib
import json
import os
import sys
import time
import traceback
import urllib.error

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import _rt as rt

os.environ["MUHAE_FREEZE_S"] = "5"
os.environ["MUHAE_WATCHDOG_AUTO"] = "reload"
OKT = {"id": "OKTRACK0001", "title": "ok", "artist": "a", "thumbnail": ""}
FROZE = {"id": "FROZE000001", "title": "bad", "artist": "a", "thumbnail": ""}
SEED = "localStorage.setItem('muhae.session',JSON.stringify({queue:[%s],index:0,pos:3,shuffle:false,repeat:'off',speed:1}))"


def use_data(d):
    """Point the muhae_* modules of THIS process at data dir d (the backend subprocess gets it through env)."""
    os.environ["MUHAE_DATA"] = d
    from muhae import paths as muhae_paths, recovery as muhae_recovery, watchdog as muhae_watchdog
    for m in (muhae_paths, muhae_recovery, muhae_watchdog):
        importlib.reload(m)
    return muhae_recovery, muhae_watchdog


def wait(cond, secs, step=0.5):
    end = time.time() + secs
    while time.time() < end:
        try:
            v = cond()
            if v:
                return v
        except Exception:
            pass
        time.sleep(step)
    return None


class Host:
    def __init__(self, srv, ch_ref):
        self.srv, self.ch, self.kills, self.restarts = srv, ch_ref, 0, []
        self.base = srv.base

    visible = staticmethod(lambda: True)
    quitting = staticmethod(lambda: False)

    def navigate(self, url):
        self.ch[0].cmd("Page.navigate", {"url": url}, 5)

    def kill_renderers(self):
        self.kills += 1
        rt.kill_pids(self.ch[0].renderer_pids())

    def restart(self, safe):
        self.restarts.append(safe)


def freeze_setup(d, prof):
    """Backend with the test freeze hook, Chrome showing the app, then a saved session that freezes the page on restore."""
    srv = rt.Server(d, MUHAE_TEST_FREEZE_ON_RESTORE=1, MUHAE_FREEZE_S=5)
    ch = rt.Chrome(prof)
    ch.nav(srv.base, 4)
    assert ch.ev("!!window.MHRecovery && !!window.MH") is True, "app did not load"
    ch.ev(SEED % json.dumps(FROZE))
    time.sleep(6)                                   # let Chrome flush localStorage to disk (matters for the safe-mode restart test)
    ch.nav(srv.base, 1)
    assert wait(lambda: ch.ev("1+1", 1.5) is None, 10, 1), "page did not freeze"
    return srv, ch


def run_watchdog(rec, wdm, srv, ch_ref, host, secs=40):
    wd = wdm.Watchdog(host)
    wd.load_t, wd.visible_since = time.time() - 30, time.time() - 30
    t0 = time.time()
    handled = []
    orig = wd.handle
    wd.handle = lambda c: (handled.append(c), orig(c))[1]
    while time.time() - t0 < secs and not handled:
        wd.tick()
        time.sleep(1)
    return wd, handled


def test_freeze_reload():
    d, prof = rt.tmpdir("d"), rt.tmpdir("p")
    rec, wdm = use_data(d)
    srv = ch = None
    try:
        srv, ch = freeze_setup(d, prof)
        host = Host(srv, [ch])
        os.environ["MUHAE_WATCHDOG_AUTO"] = "reload"
        wdm.AUTO = {"reload": wdm.RELOAD}
        wd, handled = run_watchdog(rec, wdm, srv, [ch], host)
        assert handled == [wdm.RELOAD], f"watchdog did not detect the freeze ({handled})"
        assert FROZE["id"] in rec.state()["bad"], "restoring song not marked bad"
        ok = wait(lambda: ch.ev("!!(window.MHRecovery && MHRecovery.ready)", 2), 25)
        assert ok, f"page did not recover (kills={host.kills}, restarts={host.restarts})"
        assert ch.ev("MH.player.cur") is None, "bad song was restored again"
        print(f"   reload ladder: renderer kills={host.kills}, full restarts={host.restarts}")
    finally:
        ch and ch.close(); srv and srv.stop(); rt.cleanup(d, prof)


def test_freeze_safe():
    d, prof = rt.tmpdir("d"), rt.tmpdir("p")
    rec, wdm = use_data(d)
    srv = ch = None
    try:
        srv, ch = freeze_setup(d, prof)
        host = Host(srv, [ch])
        wdm.AUTO = {"safe": wdm.SAFE}
        os.environ["MUHAE_WATCHDOG_AUTO"] = "safe"
        wd, handled = run_watchdog(rec, wdm, srv, [ch], host)
        assert handled == [wdm.SAFE] and host.restarts == [True], f"safe restart not requested ({handled}, {host.restarts})"
        ch.close()                                   # the shell restart: new window, same profile and data dir
        ch = rt.Chrome(prof)
        ch.nav(srv.base, 5)
        assert ch.ev("1+1", 3) == 2, "UI not responding in safe mode"
        assert ch.ev("document.documentElement.dataset.safe") == "1"
        assert ch.ev("document.documentElement.dataset.fx") == "lite"
        assert ch.ev("MH.settings.viz") is False and ch.ev("MH.settings.perfMode") == "lite"
        assert ch.ev("MH.player.cur") is None, "session restored in safe mode"
        assert ch.ev("!!document.querySelector('.rec-banner')"), "safe-mode banner missing"
        ch.ev("document.querySelector('.rec-b[data-a=exit]').click()")
        time.sleep(3)
        assert ch.ev("document.documentElement.dataset.safe") is None, "exit safe mode did not leave safe mode"
        assert not rec.state()["safe"]
    finally:
        ch and ch.close(); srv and srv.stop(); rt.cleanup(d, prof)


def test_corrupt():
    d, prof = rt.tmpdir("d"), rt.tmpdir("p")
    rec, wdm = use_data(d)
    pls = [{"id": "fav-01", "title": "Fav", "description": "", "tracks": [{"id": "p1"}]}]
    json.dump(pls, open(os.path.join(d, "muhae_local_playlists.json"), "w"))
    json.dump({"history": []}, open(os.path.join(d, "muhae_user_taste.json"), "w"))
    srv = ch = None
    try:
        srv = rt.Server(d)
        ch = rt.Chrome(prof)
        ch.nav(srv.base, 3)
        ch.ev("localStorage.setItem('muhae.settings',JSON.stringify({theme:'black',vol:0.5,autoplay:false,_v:2}))")
        ch.ev(SEED % json.dumps(OKT))
        ch.nav(srv.base, 3)
        assert wait(lambda: rt.jget(srv.base + "api/muhae/recovery/info")["backups"], 20), "no backup was taken after a healthy start"
        port = srv.port
        srv.stop()
        for name, junk in (("muhae_local_playlists.json", "[{oops"), ("muhae_user_taste.json", ""), ("window.json", "{{"), ("desktop.json", "nope"), ("cache_artist.json", "x")):
            open(os.path.join(d, name), "w").write(junk)
        ch.ev("localStorage.setItem('muhae.settings','{bad');localStorage.setItem('muhae.session','[1,2')")
        time.sleep(1)
        srv = rt.Server(d, MUHAE_PORT=port)
        g = lambda n: os.path.join(d, n)
        assert json.load(open(g("muhae_local_playlists.json"))) == pls, "playlists not restored from backup"
        assert json.load(open(g("muhae_user_taste.json"))) == {"history": []}, "taste not restored from backup"
        assert glob.glob(g("muhae_local_playlists.json.corrupt-*")) and glob.glob(g("window.json.corrupt-*")), "bad files not quarantined"
        assert not os.path.exists(g("window.json")) and not os.path.exists(g("cache_artist.json"))
        ch.nav(srv.base, 4)
        assert ch.ev("1+1", 3) == 2
        assert ch.ev("JSON.parse(localStorage.getItem('muhae.settings')).theme") == "black", "settings not restored"
        assert ch.ev("JSON.parse(localStorage.getItem('muhae.session')).queue[0].id") == "OKTRACK0001", "session not restored"
        assert any("settings" in h for h in ch.ev("MHRecovery.healed")), "no 'repaired' notice"
        assert glob.glob(g("localstorage-settings.txt.corrupt-*")), "damaged localStorage value not quarantined"
        assert len(rec.list_backups()) <= 3
    finally:
        ch and ch.close(); srv and srv.stop(); rt.cleanup(d, prof)


def test_loop():
    d = rt.tmpdir("d")
    rec, _ = use_data(d)
    try:
        for i in range(3):
            assert not rec.begin_start()["safe"], f"safe too early at start {i + 1}"
        assert rec.begin_start()["safe"], "3 failed starts did not trigger safe mode"
        rec.do_action("safe_off")
        assert not rec.state()["safe"]
        assert not rec.begin_start()["safe"], "streak not reset by leaving safe mode"
        rec.mark_ready(); rec.mark_clean()
        assert not rec.begin_start()["safe"]
        assert rec.begin_start(force_safe=True)["safe"], "--safe flag ignored"
        rec.update(lambda s: s.update(safe=False, runs=[]))
        rec.begin_start(); rec.mark_ready()
        rec.update(lambda s: s["runs"][-1].update(t_hb=s["runs"][-1]["t_ready"] + 120))   # killed after 2 healthy minutes: not a failure
        assert not rec.run_failed(rec.state()["runs"][-1])
        rec.update(lambda s: s["runs"][-1].update(frozen=True))
        assert rec.run_failed(rec.state()["runs"][-1]), "frozen run must count as failed"
    finally:
        rt.cleanup(d)


def test_geometry():
    d = rt.tmpdir("d")
    rec, _ = use_data(d)
    try:
        mons = [(0, 0, 2560, 1380)]
        data = {"a": {"rect": [-32000, -32000, 1000, 700], "max": False}, "b": {"rect": [2500, 1300, 1000, 700]}, "c": {"rect": [100, 100, 1280, 820]},
                "d": {"rect": ["x", 1, 2, 3]}, "e": {"rect": [0, 0, 1e9, 700]}, "f": 5}
        out = rec.fix_geometry(data, mons)
        assert "rect" not in out["a"] and "rect" not in out["b"] and "rect" not in out["d"] and "rect" not in out["e"], out
        assert out["c"]["rect"] == [100, 100, 1280, 820] and "f" not in out
    finally:
        rt.cleanup(d)


def test_page():
    """/recovery works with every script and stylesheet of the app blocked, and its actions work."""
    d, prof = rt.tmpdir("d"), rt.tmpdir("p")
    rec, _ = use_data(d)
    srv = ch = None
    try:
        srv = rt.Server(d)
        html = rt.get(srv.base + "recovery").decode()
        assert "<script src" not in html and "/static/" not in html, "recovery page depends on app assets"
        ch = rt.Chrome(prof)
        ch.cmd("Network.enable"); ch.cmd("Network.setBlockedURLs", {"urls": ["*static/js/*", "*static/css/*"]})
        ch.nav(srv.base + "recovery?why=boot", 2)
        assert "did not finish opening" in ch.ev("document.getElementById('st').textContent"), "recovery page did not render"
        ch.ev("document.getElementById('safe').click()")
        assert wait(lambda: rec.state()["safe"], 5), "Safe mode button did nothing"
        ch.cmd("Network.setBlockedURLs", {"urls": []})
        ch.nav(srv.base, 4)
        assert ch.ev("document.documentElement.dataset.safe") == "1" and ch.ev("!!document.querySelector('.rec-banner')")
    finally:
        ch and ch.close(); srv and srv.stop(); rt.cleanup(d, prof)


def test_actions():
    d, prof = rt.tmpdir("d"), rt.tmpdir("p")
    rec, _ = use_data(d)
    srv = ch = None
    try:
        srv = rt.Server(d)
        ch = rt.Chrome(prof)
        ch.nav(srv.base, 3)
        ch.ev("localStorage.setItem('muhae.settings',JSON.stringify({theme:'black',fx:false,perfMode:'lite',autoplay:false,_v:2}))")
        ch.ev(SEED % json.dumps(OKT))
        P = srv.base + "api/muhae/recovery/action"
        assert rt.post(P, {"action": "reset_appearance"})["success"] and rt.post(P, {"action": "reset_session"})["success"]
        ch.nav(srv.base, 3)
        s = json.loads(ch.ev("localStorage.getItem('muhae.settings')"))
        assert "theme" not in s and "fx" not in s and "perfMode" not in s and s["autoplay"] is False, s
        assert ch.ev("localStorage.getItem('muhae.session')") is None, "session not reset"
        try:
            rt.post(P, {"action": "nope"})
            raise AssertionError("unknown action accepted")
        except urllib.error.HTTPError as e:
            assert e.code == 400
        assert wait(lambda: rt.jget(srv.base + "api/muhae/recovery/info")["backups"], 20), "no backup"
        name = rt.jget(srv.base + "api/muhae/recovery/info")["backups"][0]["name"]
        ch.ev("localStorage.setItem('muhae.settings','{}')")
        assert rt.post(P, {"action": "restore_backup", "arg": name})["success"]
        ch.nav(srv.base, 3)
        assert ch.ev("JSON.parse(localStorage.getItem('muhae.settings')).autoplay") is False, "backup not restored"
    finally:
        ch and ch.close(); srv and srv.stop(); rt.cleanup(d, prof)


TESTS = {k[5:]: v for k, v in globals().items() if k.startswith("test_")}

if __name__ == "__main__":
    names = sys.argv[1:] or list(TESTS)
    bad = 0
    for n in names:
        t0 = time.time()
        try:
            TESTS[n]()
            print(f"PASS {n} ({time.time() - t0:.0f}s)")
        except Exception:
            bad += 1
            print(f"FAIL {n}")
            traceback.print_exc()
    sys.exit(1 if bad else 0)
