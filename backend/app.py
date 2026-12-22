from flask import Flask, jsonify, request

import actions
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


@app.get("/api/actions")
def get_actions():
    db = get_db()
    try:
        return jsonify([dict(r) for r in db.execute("SELECT * FROM action_log ORDER BY id DESC")])
    finally:
        db.close()


@app.post("/api/simulate")
def simulate():
    pass


@app.post("/api/reset")
def reset():
    pass
