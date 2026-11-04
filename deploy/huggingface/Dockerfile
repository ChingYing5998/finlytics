# Finlytics on a Hugging Face Docker Space: one container serving the
# React website at / and the Flask API at /api, on port 7860.

# ---- 1. Build the React website ----
FROM node:22-slim AS web
WORKDIR /web
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
# Space variable, passed in at build time (Google Sign-In button)
ARG VITE_GOOGLE_CLIENT_ID=""
ENV VITE_API_URL=/api \
    VITE_GOOGLE_CLIENT_ID=$VITE_GOOGLE_CLIENT_ID
RUN npm run build

# ---- 2. Backend + model ----
FROM python:3.12-slim
ENV PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1
RUN useradd -m -u 1000 user
WORKDIR /app
COPY backend/requirements.txt backend/requirements.txt
RUN pip install -r backend/requirements.txt huggingface_hub
COPY --chown=user . .
COPY --from=web --chown=user /web/dist frontend/dist
RUN chown user /app
USER user
EXPOSE 7860
# One worker: the model is loaded once, and the reminder and backup
# threads run once
CMD ["gunicorn", "-w", "1", "--threads", "4", "--timeout", "180", "-b", "0.0.0.0:7860", "serve:application"]
