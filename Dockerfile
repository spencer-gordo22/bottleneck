FROM node:22-slim AS frontend
WORKDIR /app/frontend
COPY frontend/package*.json ./
RUN npm install
COPY frontend/ ./
# tsc -b also checks words.test.ts, which reads the setting names from here
COPY data/assumptions.json /app/data/
# the page is built with these in it (src/App.tsx, src/Docs.tsx)
COPY WRITEUP.md predictions.md /app/
RUN npm run build

FROM python:3.12-slim
WORKDIR /app
COPY backend/requirements.txt backend/
RUN pip install --no-cache-dir -r backend/requirements.txt
COPY backend/ backend/
COPY --from=frontend /app/frontend/dist frontend/dist
COPY data/assumptions.json data/competitors.json data/
COPY data/prices data/prices
WORKDIR /app/backend
EXPOSE 8080
# 1 worker: the copies of the shop and the limits are in its memory. 400 threads: one address can hold 350 (AT_ONCE in backend/limits.py), which leaves 50 for everyone else
CMD ["gunicorn", "--bind", "0.0.0.0:8080", "--workers", "1", "--threads", "400", "--timeout", "60", "--graceful-timeout", "4", "--keep-alive", "0", "--access-logfile", "-", "--no-control-socket", "app:app"]
