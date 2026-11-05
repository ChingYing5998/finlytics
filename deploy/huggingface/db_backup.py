# ==========================================================
# db_backup.py (Hugging Face Space only)
# A free Space's disk is wiped whenever it restarts, so finance.db
# is copied to a private Hugging Face dataset every few minutes and
# copied back when the Space starts. Needs two Space settings:
#   HF_TOKEN     - a Hugging Face access token with write permission
#   BACKUP_REPO  - the dataset to keep it in, e.g. yourname/finlytics-data
# Without them, nothing is backed up (the app still runs).
# ==========================================================

import atexit
import hashlib
import os
import shutil
import sqlite3
import tempfile
import threading
import time

ROOT = os.environ.get("APP_ROOT") or os.path.dirname(os.path.abspath(__file__))
DATABASE_PATH = os.path.join(ROOT, "finance.db")
BACKUP_FILE = "finance.db"
BACKUP_EVERY_SECONDS = int(os.environ.get("BACKUP_EVERY_SECONDS", "300"))
# Every upload is a new version of the dataset and Hugging Face keeps
# them all, so after this many uploads the old versions are cleared,
# keeping only the latest copy - storage stays at one database
SQUASH_EVERY_UPLOADS = 24

TOKEN = os.environ.get("HF_TOKEN")
REPO = os.environ.get("BACKUP_REPO")

_last_hash = None
_uploads = 0
_lock = threading.Lock()


def _enabled():
    return bool(TOKEN and REPO)


def restore():

    """Copies the saved finance.db back before the backend opens it."""

    global _last_hash

    if not _enabled():
        # Only worth saying on a Space (SPACE_ID is set there), where
        # the disk is wiped on restart
        if os.environ.get("SPACE_ID"):
            print("[backup] HF_TOKEN / BACKUP_REPO not set - finance.db is not backed up.", flush=True)
        return

    from huggingface_hub import create_repo, hf_hub_download

    try:
        create_repo(REPO, repo_type="dataset", private=True, exist_ok=True, token=TOKEN)
        downloaded = hf_hub_download(
            repo_id=REPO, repo_type="dataset", filename=BACKUP_FILE, token=TOKEN
        )
        shutil.copyfile(downloaded, DATABASE_PATH)
        _last_hash = _file_hash(DATABASE_PATH)
        print(f"[backup] Restored finance.db from {REPO}.", flush=True)
    except Exception as error:
        # First start (nothing saved yet) or the dataset can't be read
        print(f"[backup] No saved finance.db restored ({error.__class__.__name__}) - starting fresh.", flush=True)


def _file_hash(path):

    with open(path, "rb") as file:
        return hashlib.sha256(file.read()).hexdigest()


def backup_now():

    """Uploads a consistent copy of finance.db if it changed since the last upload."""

    global _last_hash, _uploads

    if not _enabled() or not os.path.exists(DATABASE_PATH):
        return

    from huggingface_hub import HfApi, upload_file

    with _lock:

        # sqlite's backup API gives a complete copy even while the app
        # is writing to the database
        snapshot = os.path.join(tempfile.gettempdir(), "finance-backup.db")
        if os.path.exists(snapshot):
            os.remove(snapshot)
        source = sqlite3.connect(DATABASE_PATH)
        target = sqlite3.connect(snapshot)
        source.backup(target)
        target.close()
        source.close()

        snapshot_hash = _file_hash(snapshot)

        if snapshot_hash == _last_hash:
            return

        upload_file(
            path_or_fileobj=snapshot,
            path_in_repo=BACKUP_FILE,
            repo_id=REPO,
            repo_type="dataset",
            token=TOKEN,
            commit_message="Back up finance.db"
        )
        _last_hash = snapshot_hash
        _uploads += 1
        print("[backup] Saved finance.db.", flush=True)

        if _uploads % SQUASH_EVERY_UPLOADS == 0:
            try:
                HfApi(token=TOKEN).super_squash_history(repo_id=REPO, repo_type="dataset")
                print("[backup] Cleared old backup versions.", flush=True)
            except Exception as error:
                print(f"[backup] Couldn't clear old versions: {error}", flush=True)


def start():

    """Backs up every few minutes, and once more when the Space shuts down."""

    if not _enabled():
        return

    def loop():
        while True:
            time.sleep(BACKUP_EVERY_SECONDS)
            try:
                backup_now()
            except Exception as error:
                print(f"[backup] Backup failed: {error}", flush=True)

    threading.Thread(target=loop, daemon=True, name="db-backup").start()
    atexit.register(lambda: _safe_final_backup())


def _safe_final_backup():

    try:
        backup_now()
    except Exception as error:
        print(f"[backup] Final backup failed: {error}", flush=True)
