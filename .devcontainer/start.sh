#!/usr/bin/env bash
# Starts Finlytics in the Codespace with one public link: the website
# at / and the Flask backend at /api, on port 7860.
#   bash .devcontainer/start.sh
set -e
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

if [ ! -f models/tabpfn_deploy_model.pkl ]; then
  echo "The models folder is missing. Drag your laptop's models folder into the"
  echo "file list on the left (next to backend and frontend), then run this again."
  exit 1
fi

echo "Building the website..."
(cd frontend && VITE_API_URL=/api npm run build --silent)

if [ -n "$CODESPACE_NAME" ]; then
  URL="https://${CODESPACE_NAME}-7860.${GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN:-app.github.dev}"
  # Links inside emails (password reset, reminders) point here
  export FRONTEND_URL="${FRONTEND_URL:-$URL}"
  # Make the link open for everyone, once the server is listening
  (sleep 15; gh codespace ports visibility 7860:public -c "$CODESPACE_NAME" >/dev/null 2>&1 \
     && echo "Link is public: $URL" \
     || echo "Set it public by hand: Ports tab -> right-click 7860 -> Port Visibility -> Public") &
  echo
  echo "Finlytics link (ready once the model has loaded): $URL"
  echo
fi

export APP_ROOT="$ROOT"
exec python -m gunicorn -w 1 --threads 4 --timeout 180 -b 0.0.0.0:7860 \
  --chdir deploy/huggingface serve:application
