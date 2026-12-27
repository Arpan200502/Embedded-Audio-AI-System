FROM python:3.12-slim-bookworm AS backend
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /vox/backend
COPY requirements.txt ./
RUN python -m pip install --no-cache-dir -r requirements.txt && python -m pip check
COPY backend/app ./app
RUN python -c "import app.main" && ffprobe -version && ffmpeg -version
CMD ["python","-m","uvicorn","app.main:app","--host","0.0.0.0","--port","8000"]

FROM node:22-bookworm-slim AS frontend
WORKDIR /vox/frontend
COPY frontend/package*.json ./
RUN npm ci --include=dev --no-audit --no-fund
COPY frontend/ ./
CMD ["npm","run","dev","--","--host","0.0.0.0","--port","5173","--strictPort"]

# Default build serves the compiled UI and API from one origin.
FROM frontend AS ui-build
RUN npm run build

FROM backend AS demo
COPY --from=ui-build /vox/frontend/dist ./static
CMD ["sh", "-c", "exec python -m uvicorn app.demo:app --host 0.0.0.0 --port ${PORT:-10000}"]
