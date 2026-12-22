import json

from flask import Flask, jsonify, request

import actions
import cost
import simulator
from db import get_db

app = Flask(__name__, static_folder="../frontend/dist", static_url_path="/")


@app.get("/api/ontology")
def get_ontology():
    pass


@app.get("/api/stats")
def get_stats():
    pass


@app.get("/api/incidents")
def get_incidents():
    pass


@app.post("/api/actions/move_worker")
def post_move_worker():
    pass


@app.post("/api/actions/log_incident")
def post_log_incident():
    pass


def _do(fn, *keys):
    body = request.get_json(silent=True) or {}
    try:
        return jsonify(ok=True, **fn(*(body.get(k) for k in keys)))
    except actions.ActionError as e:
        return jsonify(ok=False, error=str(e)), e.status


@app.post("/api/actions/commit_make")
def post_commit_make():
    return _do(actions.commit_make, "order_id", "actor", "role", "reason", "config")


@app.post("/api/actions/commit_buy")
def post_commit_buy():
    return _do(actions.commit_buy, "order_id", "quote_id", "actor", "role", "reason")


@app.post("/api/actions/five_whys")
def post_five_whys():
    return _do(actions.log_five_whys, "decision_id", "actor", "role", "problem",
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


def _model(fn, *keys):
    body = request.get_json(silent=True) or {}
    if not isinstance(body.get("config") or {}, dict):
        return jsonify(ok=False, error="config must be an object"), 400
    try:
        return jsonify(ok=True, **fn(**{k: body.get(k) for k in keys}, seed=body.get("seed", 0)))
    except (simulator.SimulatorError, cost.CostError) as e:
        return jsonify(ok=False, error=str(e)), 400


@app.post("/api/simulate")
def simulate():
    return _model(simulator.run, "order_id", "config")


@app.post("/api/cost/sweep")
def post_cost_sweep():
    return _model(cost.sweep, "order_id", "quote_id", "config", "quantities")


@app.post("/api/reset")
def reset():
    pass
