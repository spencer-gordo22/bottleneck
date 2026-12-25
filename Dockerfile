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
# --no-debug: a stray FLASK_DEBUG can't open the debugger, which runs any code
CMD ["flask", "--app", "app", "--no-debug", "run", "--host", "0.0.0.0", "--port", "8080"]
