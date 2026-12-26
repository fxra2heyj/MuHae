"""MuHae: pemutar musik YouTube Music mandiri (Flask)."""
from __future__ import annotations

import logging
import os

from dotenv import load_dotenv
from flask import Flask, jsonify, render_template, request, send_from_directory

from muhae import paths as muhae_paths

BASE = muhae_paths.RES_DIR
load_dotenv(os.path.join(muhae_paths.DATA_DIR, ".env"))
logging.basicConfig(level=logging.INFO, handlers=[logging.FileHandler(os.path.join(muhae_paths.LOG_DIR, "muhae.log"), encoding="utf-8")] if muhae_paths.FROZEN else None, format="[%(asctime)s] [%(levelname)s] %(name)s: %(message)s")
logging.getLogger("werkzeug").setLevel(logging.WARNING)   # one log line per request (stream/health polls) is pure disk I/O
logger = logging.getLogger("MuHae")
PORT = int(os.environ.get("MUHAE_PORT", "5001"))


def create_app() -> Flask:
    app = Flask(__name__, template_folder=os.path.join(BASE, "templates"), static_folder=os.path.join(BASE, "static"))
    app.config["SECRET_KEY"] = os.environ.get("SECRET_KEY", "muhae-local")
    from muhae import recovery as muhae_recovery
    if os.environ.get("MUHAE_STANDALONE") == "1":       # no desktop shell (tests, browser): this process does the crash-loop bookkeeping itself
        muhae_recovery.begin_start(os.environ.get("MUHAE_SAFE") == "1")
    else:
        muhae_recovery.heal()

    @app.route("/")
    def index():
        resp = app.make_response(render_template("index.html", boot=muhae_recovery.boot_config(), recovery_js=muhae_recovery.head_js()))
        resp.headers["Cache-Control"] = "no-cache"
        return resp

    @app.after_request
    def _static_cache(resp):   # fonts never change between releases: skip the revalidation round-trip on every launch (JS/CSS keep ETag revalidation)
        if request.path.startswith("/static/fonts/"):
            resp.headers["Cache-Control"] = "public, max-age=604800"
        elif request.path.startswith("/static/icons/"):
            resp.headers["Cache-Control"] = "public, max-age=3600"
        return resp

    @app.route("/manifest.json")
    def manifest():
        return send_from_directory("static", "manifest.json", mimetype="application/manifest+json")

    @app.route("/api/health")
    def health():
        return jsonify({"ok": True, "app": "muhae"})

    muhae_recovery.register_routes(app)
    from muhae import routes
    routes.register(app)
    from muhae import library
    library.register(app)
    from muhae import updater
    updater.register(app)
    return app


def main() -> None:
    app = create_app()
    logger.info("MuHae berjalan di http://127.0.0.1:%d", PORT)
    app.run(host="127.0.0.1", port=PORT, threaded=True, use_reloader=False)


if __name__ == "__main__":
    main()
