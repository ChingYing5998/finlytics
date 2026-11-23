#!/usr/bin/env bash
# Runs once when the Codespace is created: installs the backend's
# Python packages (CPU-only PyTorch, TabPFN, SHAP...) and the website's
# packages. Takes about 5-10 minutes.
set -e
cd "$(dirname "$0")/.."

python -m pip install --upgrade pip
pip install -r backend/requirements.txt

(cd frontend && npm ci)

echo
echo "Setup done. Upload your models folder, then run:  bash .devcontainer/start.sh"
