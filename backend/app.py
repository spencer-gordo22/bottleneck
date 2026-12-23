import json
import logging

from flask import Flask, jsonify, request
from werkzeug.exceptions import HTTPException

import actions
import cost
import import_prices
import scenario
import simulator
from db import get_db, reset_sandbox
from errors import ApiError

app = Flask(__name__, static_folder="../frontend/dist", static_url_path="/")


# every failure is json {ok: false, error}, never an html page
@app.errorhandler(ApiError)
def api_error(e):
    return jsonify(ok=False, error=str(e)), e.status


@app.errorhandler(HTTPException)
def http_error(e):
    return jsonify(ok=False, error=e.description), e.code


@app.errorhandler(Exception)
def unexpected_error(e):
    logging.exception("unhandled error")  # details stay in the server log
    return jsonify(ok=False, error="internal error"), 500


@app.get("/")
def index():
    return app.send_static_file("index.html")


def _whole(v):
    return isinstance(v, int) and not isinstance(v, bool)


def _call(fn, *keys, seed=False):
    """Validate the json body at the boundary, then call fn with the named keys."""
    body = request.get_json(silent=True)
    body = {} if body is None else body
    if not isinstance(body, dict):
        raise ApiError("request body must be a json object")
    for k in keys:
        if k.endswith("_id") and body.get(k) is None:
            raise ApiError(f"{k} is required")
        if k.endswith("_id") and not _whole(body[k]):
            raise ApiError(f"{k} must be a whole number, got {body[k]!r}")
    if "config" in keys and not isinstance(body.get("config") or {}, dict):
        raise ApiError("config must be an object")
    kwargs = {k: body.get(k) for k in keys}
    if seed:
        kwargs["seed"] = body.get("seed", 0)
        if not _whole(kwargs["seed"]):
            raise ApiError(f"seed must be a whole number, got {kwargs['seed']!r}")
    return jsonify(ok=True, **fn(**kwargs))


@app.post("/api/actions/commit_make")
def post_commit_make():
    return _call(actions.commit_make, "order_id", "actor", "role", "reason", "config")


@app.post("/api/actions/commit_buy")
def post_commit_buy():
    return _call(actions.commit_buy, "order_id", "quote_id", "actor", "role", "reason")


@app.post("/api/actions/five_whys")
def post_five_whys():
    return _call(actions.log_five_whys, "decision_id", "actor", "role", "problem",
                 "why1", "why2", "why3", "why4", "why5", "root_cause")


def _rows(sql):
    """Read-only query; *_json and notes columns come back as parsed json."""
    db = get_db()
    try:
        rows = [dict(r) for r in db.execute(sql)]
    finally:
        db.close()
    for r in rows:
        for k, v in r.items():
            if (k.endswith("_json") or k == "notes") and isinstance(v, str):
                r[k] = json.loads(v)
    return jsonify(rows)


@app.get("/api/actions")
def get_actions():
    return _rows("SELECT * FROM action_log ORDER BY id DESC")


@app.get("/api/orders")
def get_orders():
    return _rows("SELECT * FROM orders ORDER BY id")


@app.get("/api/quotes")
def get_quotes():
    return _rows("SELECT * FROM supplier_quotes ORDER BY id")


@app.get("/api/runs")
def get_runs():
    return _rows("SELECT * FROM production_runs ORDER BY id DESC")


@app.get("/api/decisions")
def get_decisions():
    return _rows("SELECT * FROM decisions ORDER BY id DESC")


@app.get("/api/assumptions")
def get_assumptions():
    return jsonify(json.loads(simulator.ASSUMPTIONS_PATH.read_text()))


@app.get("/api/prices/<series>")
def get_prices(series):
    if series not in import_prices.SERIES:
        raise ApiError(f"unknown price series {series}", 404)
    db = get_db()
    try:
        rows = db.execute("SELECT date, value FROM price_series WHERE series = ? ORDER BY date", (series,))
        points = [dict(r) for r in rows]
    finally:
        db.close()
    return jsonify(series=series, unit=import_prices.SERIES[series], points=points)


@app.post("/api/simulate")
def simulate():
    return _call(simulator.run, "order_id", "config", seed=True)


@app.post("/api/cost/sweep")
def post_cost_sweep():
    return _call(cost.sweep, "config", "quantities")


@app.post("/api/scenario")
def post_scenario():
    return _call(scenario.run, "shocks", "qty_per_day", "config")


@app.post("/api/reset")
def reset():
    body = request.get_json(silent=True)
    if not isinstance(body, dict) or body.get("confirm") != "reset":
        raise ApiError('send {"confirm": "reset"} to wipe all orders, runs, decisions and logs')
    reset_sandbox().close()
    return jsonify(ok=True)
