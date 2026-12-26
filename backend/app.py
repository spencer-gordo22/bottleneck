import hmac
import json
import logging
import os
import sys
from contextlib import suppress

from flask import Flask, g, jsonify, request
from werkzeug.exceptions import HTTPException, RequestEntityTooLarge
from werkzeug.routing import BaseConverter, IntegerConverter

import actions
import bodies
import competitors
import cost
import import_prices
import limits
import ontology
import optimize
import sandbox
import scenario
import simulator
from db import build, current, get_db
from errors import ApiError

app = Flask(__name__, static_folder="../frontend/dist", static_url_path="/")
app.config["MAX_CONTENT_LENGTH"] = 32 * 1024  # a decision is kept, so a huge one would fill the memory every copy shares
build()
# s until a busy request lets another one in. at python's usual .005, one that reads thousands of prices waits seconds in all
sys.setswitchinterval(.0001)


class Id(BaseConverter):
    regex = "[A-Za-z0-9_]{1,64}"


class RowId(IntegerConverter):
    regex = "[0-9]{1,18}"  # a longer one doesn't fit in sqlite


app.url_map.converters.update(default=Id, int=RowId)  # what <x> and <int:x> take in every route below; the rest is a 404


# all of a request is in before it counts or takes its turn, so half a one holds up nobody
@app.before_request
def come_in():
    g.seat = limits.seat(limits.address())
    if "gunicorn.socket" in request.environ:
        request.environ["gunicorn.socket"].settimeout(10)  # s to wait for a sender that stops halfway. gunicorn waits for ever
    try:
        request.get_data()
    except RequestEntityTooLarge:
        with suppress(OSError):  # cut off while still sending, they might never see the answer
            request.environ["wsgi.input"].read(min(request.content_length, 2 ** 20))
        raise


# a slow reader keeps a thread busy too, so the seat is taken until all of the answer is sent
@app.after_request
def keep_the_seat(r):
    if "seat" in g:
        r.direct_passthrough = False  # else nothing says when a file is sent
        r.call_on_close(g.pop("seat").release)
    return r


# before open_shop, so a refused call costs next to nothing
@app.before_request
def slow_down():
    if request.method != "POST":
        return
    what, n = request.endpoint, 1
    if what == "post_optimize_many":  # each plan in it counts like one asked for on its own, or this would be a way around the limit
        body = _json()
        plans = body.get("plans") if isinstance(body, dict) else None
        what, n = "post_optimize", len(plans) if plans and isinstance(plans, list) else 1
    limits.count(limits.address(), what, limits.POSTS.get(what, limits.OTHER_POSTS), "requests", n)


# every api call reads and writes the caller's own copy of the shop. no X-Session, e.g. from curl: a copy for that one call
@app.before_request
def open_shop():
    if not request.path.startswith("/api/"):
        return
    g.turn = limits.turn(limits.address())
    g.work = limits.work()
    session = request.headers.get("X-Session")
    if session is None:
        g.throwaway = sandbox.throwaway()
    known = request.headers.get("X-Session-Known") == "1"  # the page has had an answer for this id before
    current.set(g.throwaway if session is None else sandbox.path_for(session, known, limits.address()))


@app.teardown_request
def close_shop(_):
    current.set(None)
    for held in ("work", "turn", "seat"):
        if held in g:
            g.pop(held).release()
    if "throwaway" in g:
        g.throwaway.unlink()


# the only other site the page needs is google fonts. no other site gets to show this one in a frame
HEADERS = {
    "Content-Security-Policy": "default-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; "
                               "object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
    "X-Frame-Options": "DENY",  # for browsers that don't know frame-ancestors
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
}


@app.after_request
def add_headers(r):
    r.headers.update(HEADERS)
    return r


# every failure is json {ok: false, error}, never an html page
@app.errorhandler(ApiError)
def api_error(e):
    return jsonify(ok=False, error=str(e), **e.extra), e.status


@app.errorhandler(HTTPException)
def http_error(e):
    r = e.get_response()  # keeps headers like Retry-After
    error = f"a request can be {app.config['MAX_CONTENT_LENGTH'] // 1024} KB at most" if e.code == 413 else e.description
    r.data = json.dumps({"ok": False, "error": error})
    r.content_type = "application/json"
    return r


@app.errorhandler(Exception)
def unexpected_error(e):
    logging.exception("unhandled error")  # details stay in the server log
    return jsonify(ok=False, error="something went wrong on the server"), 500


@app.get("/")
def index():
    return app.send_static_file("index.html")


def _json():
    """The json body, None if there is none or it's broken."""
    try:
        return request.get_json(silent=True)
    except RecursionError:  # thousands of [ in a row: older pythons, like the Dockerfile's, give up this way
        return None


def _call(fn, fields, **path):
    """Validate the json body at the boundary, then call fn with path values and the body's fields."""
    body = _json()
    if body is None and request.get_data().strip() not in (b"", b"null"):  # a typo must not run on the shop's own values
        raise ApiError("request body must be valid json, sent as application/json")
    body = {} if body is None else body
    if not isinstance(body, dict):
        raise ApiError("request body must be a json object")
    bodies.check(body, fields)
    return jsonify(ok=True, **fn(**path, **{k: body.get(k) for k in fields}))


@app.post("/api/actions/<action>")
def post_action(action):
    return _call(actions.act, {**bodies.ANSWER, "inputs": bodies.INPUTS.get(action)}, action=action)


@app.post("/api/proposals/<int:proposal_id>/approve")
def post_approve(proposal_id):
    return _call(actions.approve, bodies.ANSWER, proposal_id=proposal_id)


@app.post("/api/proposals/<int:proposal_id>/reject")
def post_reject(proposal_id):
    return _call(actions.reject, bodies.ANSWER, proposal_id=proposal_id)


@app.get("/api/decisions")
def get_decisions():
    """The whole log, newest first; *_json columns parsed, proposals with their current status."""
    db = get_db()
    try:
        rows = [dict(r) for r in db.execute("SELECT * FROM decisions ORDER BY id DESC")]
        for r in rows:
            for k in [k for k in r if k.endswith("_json")]:
                r[k] = json.loads(r[k])
            if r["action"] == "propose_change":
                r["proposal_status"] = actions.proposal_status(db, r["id"])
    finally:
        db.close()
    return jsonify(rows)


@app.get("/api/objects")
def get_object_types():
    return jsonify(ok=True, **ontology.types())


@app.get("/api/objects/<t>")
def get_objects(t):
    return jsonify(ok=True, **ontology.of_type(t))


@app.get("/api/objects/<t>/<i>")
def get_object(t, i):
    role = request.args.get("role")
    bodies.check(role, bodies.WORD, "role")
    return jsonify(ok=True, **ontology.one(t, i, role))


@app.get("/api/summary")
def get_summary():
    return jsonify(ok=True, **actions.summary())


@app.get("/api/assumptions")
def get_assumptions():
    return jsonify(json.loads(cost.ASSUMPTIONS_PATH.read_text()))


@app.get("/api/competitors")
def get_competitors():
    return jsonify(ok=True, **competitors.run())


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


@app.post("/api/cost/sweep")
def post_cost_sweep():
    return _call(cost.sweep, bodies.SWEEP)


@app.post("/api/simulate")
def post_simulate():
    return _call(simulator.run_days, bodies.SIMULATE)


@app.post("/api/scenario")
def post_scenario():
    return _call(scenario.run, bodies.SCENARIO)


@app.post("/api/optimize")
def post_optimize():
    return _call(optimize.run, bodies.OPTIMIZE)


@app.post("/api/optimize/many")
def post_optimize_many():
    return _call(optimize.run_many, bodies.OPTIMIZE_MANY)


@app.post("/api/reset")
def reset():
    # sent as Reset-Token: the server drops headers with an underscore in the name
    token = os.environ.get("RESET_TOKEN", "")
    if not token or not hmac.compare_digest(request.headers.get("Reset-Token", "").encode(), token.encode()):
        raise ApiError("reset needs the right Reset-Token header" if token else "reset is off: RESET_TOKEN is not set", 403)
    if _json() != {"confirm": "reset"}:
        raise ApiError('send {"confirm": "reset"} to rebuild the shop new visitors start from')
    build()
    return jsonify(ok=True)
