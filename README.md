# Bottleneck

Make-or-buy optimizer for a small dumpling shop, built on an ontology of objects, links and actions.

**Live:** https://bottleneck.fly.dev · [Writeup](WRITEUP.md) · [Predictions](predictions.md)

Should a small dumpling shop fold its own dumplings, by hand or by machine, or buy them frozen? The app models the shop as a Palantir-style ontology, runs the costs and a kitchen simulator on it, and applies ideas from Brian Potter's *The Origins of Efficiency*: fixed costs, bottlenecks, learning curves and buffers.

## Stack

- **Backend:** Python, Flask, SQLite, gunicorn
- **Frontend:** React + TypeScript (Vite)
- **Hosting:** Fly.io

## How it works

- The shop is stored in generic ontology tables: `objects`, `object_properties` (every value carries its source), `links`, and an append-only `decisions` log enforced by SQLite triggers.
- Actions are objects. Role permissions are `can_do` links, checked on the server.
- The least pork a recipe change can leave in the filling is a `rule` object, read when the change is checked. The owner can change it.
- Each visitor gets a private copy of a seed database, keyed by an `X-Session` header and deleted after an hour idle.
- The models (`cost.py`, `optimize.py`, `simulator.py`, `scenario.py`) never write anything; every change goes through the API.
- Every input except the saved price data lives in `data/assumptions.json`, either sourced with a link or marked as my choice. Price history is in `data/prices/`, other shops' prices in `data/competitors.json`.

## Layout

```
backend/    Flask API, ontology, models, tests
frontend/   React app
data/       assumptions, price series, competitor prices
```

## Requirements

- Python 3.12
- Node 22

## Install and run

```sh
python3 -m venv .venv && .venv/bin/pip install -r backend/requirements-dev.txt
(cd frontend && npm install && npm run build)
.venv/bin/flask --app backend/app run
```

Open http://127.0.0.1:5000 (on a Mac, `localhost:5000` can hit AirPlay instead).

## Test

```sh
.venv/bin/python -m pytest backend/tests
(cd frontend && npm test)
```

To run them on every commit and push: `git config core.hooksPath .githooks`

## API

```sh
curl https://bottleneck.fly.dev/api/summary -H "X-Session: $(openssl rand -hex 16)"
```

Reuse the same `X-Session` value to keep your copy of the shop between calls.

## Deploy

```sh
fly deploy
```

## Author

Spencer Gordon. Code written with Claude from my design and prompts; see [How I used AI](WRITEUP.md#how-i-used-ai).
