# ==========================================================
# start.py (Hugging Face Space entry point)
# ==========================================================
# Hugging Face runs this file (app_file in README.md). It isn't called app.py so it can't be
# confused with backend/app.py.

import os
import sys

ROOT = os.path.dirname(os.path.abspath(__file__))
os.chdir(ROOT)

# One worker: the model is loaded once, and the reminder and backup threads run once.
os.execvp(sys.executable, [
    sys.executable, "-m", "gunicorn",
    "-w", "1", "--threads", "4", "--timeout", "180",
    "-b", "0.0.0.0:7860",
    "serve:application"
])