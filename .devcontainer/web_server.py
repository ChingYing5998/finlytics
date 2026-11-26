# ==========================================================
# web_server.py (GitHub Codespaces web server)
# One link for everything: the built React website at / and the
# Flask backend at /api (the website is built with VITE_API_URL=/api).
# ==========================================================

import os
import sys

from flask import Flask, send_from_directory
from werkzeug.middleware.dispatcher import DispatcherMiddleware

# The repo root, which holds backend/ and frontend/ (start.sh sets
# APP_ROOT; otherwise it is the folder above .devcontainer)
ROOT = os.environ.get("APP_ROOT") or os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BACKEND_DIR = os.path.join(ROOT, "backend")
DIST_DIR = os.path.join(ROOT, "frontend", "dist")

# backend first, so "app" is backend/app.py
sys.path.insert(0, BACKEND_DIR)

os.chdir(BACKEND_DIR)

from app import app as api  # noqa: E402


website = Flask(__name__, static_folder=None)


@website.route("/", defaults={"path": ""})
@website.route("/<path:path>")
def serve_website(path):

    # Real files (JS, CSS, images) as they are; every other path is a
    # page of the React app, which index.html handles
    if path and os.path.isfile(os.path.join(DIST_DIR, path)):
        return send_from_directory(DIST_DIR, path)

    return send_from_directory(DIST_DIR, "index.html")


application = DispatcherMiddleware(website, {"/api": api})
