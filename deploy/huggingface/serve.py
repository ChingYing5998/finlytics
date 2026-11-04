# ==========================================================
# serve.py (Hugging Face Space entry point)
# One link for everything: the built React website at / and the
# Flask backend at /api (the website is built with VITE_API_URL=/api).
# The saved database is restored before the backend starts, so the
# backend opens the restored finance.db.
# ==========================================================

import os
import sys

from flask import Flask, send_from_directory
from werkzeug.middleware.dispatcher import DispatcherMiddleware

ROOT = os.path.dirname(os.path.abspath(__file__))
BACKEND_DIR = os.path.join(ROOT, "backend")
DIST_DIR = os.path.join(ROOT, "frontend", "dist")

# backend first, so "app" is backend/app.py
sys.path[:0] = [BACKEND_DIR, ROOT]

import db_backup  # noqa: E402

os.chdir(BACKEND_DIR)

db_backup.restore()

from app import app as api  # noqa: E402

db_backup.start()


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
