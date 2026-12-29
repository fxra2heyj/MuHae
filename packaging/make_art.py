"""Draws the installer's pictures and font into packaging/ui (committed, so a normal build does not need this).
Run after a design change:  pip install pillow fonttools brotli  then  python packaging/make_art.py"""
import base64
import os
import subprocess
import tempfile

from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "packaging", "ui")
EDGE = next(p for p in (r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe", r"C:\Program Files\Microsoft\Edge\Application\msedge.exe") if os.path.exists(p))
SCALES = (100, 125, 150, 175, 200)
# name: (x, y, w, h, css, inner html). All numbers are multiples of 4, so every scale lands on whole pixels.
GLOW = "background:radial-gradient(220px 200px at 50% {y}px,rgba(250,45,72,.30),rgba(250,45,72,.10) 48%,transparent 74%),#1c1c1e"
ICON = '<img src="{icon}" style="position:absolute;left:{x}px;top:{y}px;width:{s}px;height:{s}px;filter:drop-shadow(0 8px 16px rgba(0,0,0,.4))">'
CARD = '<div style="position:absolute;left:28px;top:240px;width:384px;height:144px;border-radius:16px;background:#2a2a2c"><i style="position:absolute;left:16px;right:16px;top:48px;height:1px;background:#3a3a3c"></i><i style="position:absolute;left:16px;right:16px;top:96px;height:1px;background:#3a3a3c"></i></div>'
CROSS = '<svg viewBox="0 0 24 24" style="position:absolute;inset:8px;width:12px;height:12px" fill="none" stroke="{c}" stroke-width="2.6" stroke-linecap="round"><path d="M4 4l16 16M20 4 4 20"/></svg>'
KNOB = '<i style="position:absolute;top:2px;left:{x}px;width:20px;height:20px;border-radius:50%;background:#fff;box-shadow:0 1px 3px rgba(0,0,0,.4)"></i>'


def pill(c, r=22):
    return f'<i style="position:absolute;inset:0;border-radius:{r}px;background:{c}"></i>'


ART = {
    "setup": (0, 0, 440, 520, GLOW.format(y=96), ICON.format(icon="{icon}", x=176, y=52, s=88) + CARD),
    "busy": (440, 0, 440, 520, GLOW.format(y=160), ICON.format(icon="{icon}", x=164, y=104, s=112)),
    "primary": (0, 520, 384, 44, "background:#1c1c1e", pill("#ffffff")),
    "primary_h": (0, 564, 384, 44, "background:#1c1c1e", pill("#e2e2e6")),
    "second": (0, 608, 384, 44, "background:#1c1c1e", pill("#2c2c2e")),
    "second_h": (0, 652, 384, 44, "background:#1c1c1e", pill("#3a3a3c")),
    "on": (400, 520, 40, 24, "background:#2a2a2c", pill("#fa2d48", 12) + KNOB.format(x=18)),
    "off": (400, 544, 40, 24, "background:#2a2a2c", pill("#48484a", 12) + KNOB.format(x=2)),
    "close": (440, 520, 28, 28, "background:#1c1c1e", CROSS.format(c="#98989f")),
    "close_h": (440, 548, 28, 28, "background:#1c1c1e", pill("#3a3a3c", 14) + CROSS.format(c="#ffffff")),
    # outside the round ends: the window on the left, the track on the right (Setup moves the right end along the track)
    "fill": (0, 700, 320, 8, "background:linear-gradient(90deg,#1c1c1e 50%,#38383a 50%)", pill("#fa2d48", 4)),
    "track": (0, 708, 320, 8, "background:#1c1c1e", pill("#38383a", 4)),
}


def pictures():
    icon = "data:image/png;base64," + base64.b64encode(open(os.path.join(ROOT, "static", "icons", "icon-512.png" if os.path.exists(os.path.join(ROOT, "static", "icons", "icon-512.png")) else "icon-192.png"), "rb").read()).decode()
    html = "<!doctype html><style>*{margin:0;box-sizing:border-box}html,body{background:transparent;overflow:hidden}</style>" + "".join(
        f'<div style="position:absolute;overflow:hidden;left:{x}px;top:{y}px;width:{w}px;height:{h}px;{css}">{inner.replace("{icon}", icon)}</div>' for x, y, w, h, css, inner in ART.values())
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as d:
        page = os.path.join(d, "a.html")
        open(page, "w", encoding="utf-8").write(html)
        runs = [(s, subprocess.Popen([EDGE, "--headless=new", "--disable-gpu", "--hide-scrollbars", "--no-first-run", f"--user-data-dir={d}\\p{s}", f"--force-device-scale-factor={s / 100}",
                                      "--window-size=880,900", f"--screenshot={d}\\{s}.png", page], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)) for s in SCALES]
        for s, p in runs:
            p.wait(60)
            sheet = Image.open(os.path.join(d, f"{s}.png")).convert("RGB")
            for name, (x, y, w, h, _c, _i) in ART.items():
                sheet.crop([v * s // 100 for v in (x, y, x + w, y + h)]).save(os.path.join(OUT, f"{name}_{s}.png"), optimize=True)


def font():
    """Inter (SIL OFL), Latin only, as a normal and a bold file of one family Windows can load privately."""
    for weight, style in ((450, "Regular"), (680, "Bold")):
        f = TTFont(os.path.join(ROOT, "static", "fonts", "InterVariable.woff2"))
        f = instancer.instantiateVariableFont(f, {a.axisTag: weight if a.axisTag == "wght" else 20 for a in f["fvar"].axes})
        o = subset.Options(layout_features=["kern", "calt", "liga"], name_IDs=["*"])
        s = subset.Subsetter(o)
        s.populate(unicodes=[*range(0x20, 0x17F), 0x2013, 0x2014, 0x2019, 0x2022, 0x2026, 0x2192, 0xB7])
        s.subset(f)
        f.flavor = None
        for n in list(f["name"].names):
            if n.nameID in (16, 17, 21, 22, 25):
                f["name"].removeNames(nameID=n.nameID)
        for i, v in ((1, "MuHae Setup"), (2, style), (3, "MuHaeSetup-" + style), (4, "MuHae Setup " + style), (6, "MuHaeSetup-" + style)):
            f["name"].setName(v, i, 3, 1, 0x409)
        bold = style == "Bold"
        f["OS/2"].usWeightClass, f["head"].macStyle = (700 if bold else 400), int(bold)
        f["OS/2"].fsSelection = (f["OS/2"].fsSelection & ~0x61) | (0x20 if bold else 0x40)
        f.save(os.path.join(OUT, style.lower() + ".ttf"))


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    pictures()
    font()
