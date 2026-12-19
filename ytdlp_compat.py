"""ytdlp_compat - mencegah yt-dlp memanggil runtime JavaScript (deno/node/bun) secara otomatis.

yt-dlp >= 2025 memanggil `deno` setiap kali memuat YouTube. Di mesin yang deno-nya rusak (crash),
ini memunculkan jendela/dialog deno.exe dan membuat pemutaran gagal. Audio-only tetap bisa diambil
tanpa runtime JS, jadi default-nya dimatikan. Aktifkan lagi dengan variabel lingkungan
YTDLP_ENABLE_JS_RUNTIME=1 jika deno Anda sehat.
"""
import os

try:
    from yt_dlp.YoutubeDL import YoutubeDL as _YDL
except Exception:  # yt-dlp tidak terpasang
    _YDL = None

if _YDL is not None and not getattr(_YDL, "_joju_no_js_runtime", False):
    _orig_init = _YDL.__init__

    def _init(self, params=None, auto_init=True):
        params = dict(params or {})
        if not os.environ.get("YTDLP_ENABLE_JS_RUNTIME"):
            params.setdefault("js_runtimes", {})
        _orig_init(self, params, auto_init)

    _YDL.__init__ = _init
    _YDL._joju_no_js_runtime = True
