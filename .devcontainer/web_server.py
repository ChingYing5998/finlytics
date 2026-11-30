# ==========================================================
# web_server.py (GitHub Codespaces web server)
# One link for everything: the built React website at / and the
# Flask backend at /api (the website is built with VITE_API_URL=/api).
# ==========================================================

import gzip
import mimetypes
import os
import sys

from flask import Flask, Response, request, send_from_directory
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


# Faster first open through the Codespace link:
# - JS, CSS, SVG and HTML are sent gzip-compressed (about 4 times smaller); each file is
#   compressed once and kept in memory until it changes
# - files in assets/ have a hash in their name that changes on every build, so the browser can
#   keep them for a year and does not download them again on the next visit; index.html is
#   always checked, so a new build is picked up straight away
COMPRESSIBLE = (".js", ".css", ".html", ".svg", ".json")
_gzip_cache = {}


def _gzipped(full_path):
    mtime = os.path.getmtime(full_path)
    cached = _gzip_cache.get(full_path)

    if cached and cached[0] == mtime:
        return cached[1]

    with open(full_path, "rb") as file:
        data = gzip.compress(file.read(), compresslevel=6)

    _gzip_cache[full_path] = (mtime, data)
    return data


def _send(filename):
    full_path = os.path.join(DIST_DIR, filename)
    accepts_gzip = "gzip" in request.headers.get("Accept-Encoding", "")

    if accepts_gzip and filename.endswith(COMPRESSIBLE):
        response = Response(
            _gzipped(full_path),
            mimetype=mimetypes.guess_type(filename)[0] or "application/octet-stream"
        )
        response.headers["Content-Encoding"] = "gzip"
        response.headers["Vary"] = "Accept-Encoding"
    else:
        response = send_from_directory(DIST_DIR, filename)

    if filename.startswith("assets/"):
        response.headers["Cache-Control"] = "public, max-age=31536000, immutable"
    else:
        response.headers["Cache-Control"] = "no-cache"

    return response


@website.route("/", defaults={"path": ""})
@website.route("/<path:path>")
def serve_website(path):

    # Real files (JS, CSS, images) as they are; every other path is a
    # page of the React app, which index.html handles
    if path and os.path.isfile(os.path.join(DIST_DIR, path)):
        return _send(path)

    return _send("index.html")


application = DispatcherMiddleware(website, {"/api": api})
