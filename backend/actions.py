import json
import math

import cost
import db as dbmod
import simulator

ROLES = {"operator", "production_manager", "procurement"}


class ActionError(Exception):
    def __init__(self, message, status=400):
        super().__init__(message)
        self.status = status


def _check_role(role, allowed=ROLES):
    if role not in ROLES:
        raise ActionError(f"unknown role {role!r}", 403)
    if role not in allowed:
        raise ActionError(f"role {role!r} may not do this; needs {' or '.join(sorted(allowed))}", 403)


def _require(value, name):
    if not isinstance(value, str) or not value.strip():
        raise ActionError(f"{name} is required")


def _open_order(db, order_id):
    order = db.execute("SELECT * FROM orders WHERE id = ?", (order_id,)).fetchone()
    if order is None:
        raise ActionError(f"order {order_id} not found", 404)
    if order["status"] != "open":
        raise ActionError(f"order {order_id} is {order['status']}, not open")
    return order


def _log(db, actor, role, action, object_type, object_id, before, after, reason=None):
    db.execute(
        "INSERT INTO action_log (actor, role, action, object_type, object_id, before_json, after_json, reason)"
        " VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        (actor, role, action, object_type, object_id, json.dumps(before), json.dumps(after), reason),
    )


def _predict(fn, *args):
    # a present-but-invalid value fails the action: the decision would rest on bad numbers
    try:
        return json.dumps(fn(*args))
    except (simulator.SimulatorError, cost.CostError) as e:
        raise ActionError(f"cannot predict this decision: {e}") from None


def _run(fn):
    """One transaction: fn raises -> rollback, nothing changes."""
    db = dbmod.get_db(write=True)
    try:
        with db:
            db.execute("BEGIN IMMEDIATE")  # validation reads and writes see the same state
            return fn(db)
    finally:
        db.close()


def commit_make(order_id, actor, role, reason, config):
    def act(db):
        _check_role(role, {"production_manager"})
        _require(actor, "actor")
        _require(reason, "reason")
        order = _open_order(db, order_id)
        assumptions = json.loads(simulator.ASSUMPTIONS_PATH.read_text())
        cfg = config or {}
        ykey = "near_net_yield" if cfg.get("near_net") else "yield"  # same rule as simulator.run
        y = cfg.get(ykey)
        if y is None:
            y = assumptions.get(ykey, {}).get("value")
        if y is None:
            raise ActionError(f"missing assumption: {ykey} (not in config, and assumptions.json {ykey}.value is null)")
        if isinstance(y, bool) or not isinstance(y, (int, float)) or not 0 < y <= 1:
            raise ActionError(f"{ykey} must be a number in (0, 1], got {y!r}")

        predicted = _predict(cost.predict_make, order_id, cfg)
        qty_started = math.ceil(order["qty_accepted_needed"] / y)
        run_id = db.execute(
            "INSERT INTO production_runs (order_id, qty_started, config_json) VALUES (?, ?, ?)",
            (order_id, qty_started, json.dumps(cfg)),
        ).lastrowid
        decision_id = db.execute(
            "INSERT INTO decisions (order_id, choice, run_id, inputs_json, assumptions_json, predicted_json, actor, role, reason)"
            " VALUES (?, 'make', ?, ?, ?, ?, ?, ?, ?)",
            (order_id, run_id, json.dumps({"order_id": order_id, "config": cfg, "yield_used": y}),
             json.dumps(assumptions), predicted, actor, role, reason),
        ).lastrowid
        db.execute("UPDATE orders SET status = 'make_committed' WHERE id = ?", (order_id,))
        _log(db, actor, role, "commit_make", "order", order_id,
             {"status": "open"},
             {"status": "make_committed", "run_id": run_id, "decision_id": decision_id, "qty_started": qty_started},
             reason)
        return {"decision_id": decision_id, "run_id": run_id, "qty_started": qty_started}

    return _run(act)


def commit_buy(order_id, quote_id, actor, role, reason):
    def act(db):
        _check_role(role, {"procurement"})
        _require(actor, "actor")
        _require(reason, "reason")
        order = _open_order(db, order_id)
        quote = db.execute("SELECT * FROM supplier_quotes WHERE id = ?", (quote_id,)).fetchone()
        if quote is None:
            raise ActionError(f"quote {quote_id} not found", 404)
        if not json.loads(quote["price_tiers_json"]):
            raise ActionError(f"quote {quote_id} has no price tiers")
        if "bait_price" in json.loads(quote["notes"] or "{}").get("flags", []):
            raise ActionError(f"quote {quote_id} is flagged bait_price")
        if quote["part_type"] != order["part_type"]:
            raise ActionError(f"quote {quote_id} is for {quote['part_type']}, order needs {order['part_type']}")

        assumptions = json.loads(simulator.ASSUMPTIONS_PATH.read_text())
        predicted = _predict(cost.predict_buy, order_id, quote_id, quote["lead_days"])
        db.execute("UPDATE supplier_quotes SET frozen = 1 WHERE id = ?", (quote_id,))
        decision_id = db.execute(
            "INSERT INTO decisions (order_id, choice, quote_id, inputs_json, assumptions_json, predicted_json, actor, role, reason)"
            " VALUES (?, 'buy', ?, ?, ?, ?, ?, ?, ?)",
            (order_id, quote_id, json.dumps({"order_id": order_id, "quote_id": quote_id}),
             json.dumps(assumptions), predicted, actor, role, reason),
        ).lastrowid
        db.execute("UPDATE orders SET status = 'buy_committed' WHERE id = ?", (order_id,))
        _log(db, actor, role, "commit_buy", "order", order_id,
             {"status": "open", "quote_frozen": quote["frozen"]},
             {"status": "buy_committed", "quote_id": quote_id, "quote_frozen": 1, "decision_id": decision_id},
             reason)
        return {"decision_id": decision_id}

    return _run(act)


def log_five_whys(decision_id, actor, role, problem, why1, why2=None, why3=None, why4=None, why5=None, root_cause=None):
    def act(db):
        _check_role(role)
        _require(actor, "actor")
        _require(problem, "problem")
        _require(why1, "why1")
        if db.execute("SELECT 1 FROM decisions WHERE id = ?", (decision_id,)).fetchone() is None:
            raise ActionError(f"decision {decision_id} not found", 404)
        fields = {"decision_id": decision_id, "problem": problem, "why1": why1, "why2": why2,
                  "why3": why3, "why4": why4, "why5": why5, "root_cause": root_cause}
        fw_id = db.execute(
            "INSERT INTO five_whys (decision_id, problem, why1, why2, why3, why4, why5, root_cause)"
            " VALUES (:decision_id, :problem, :why1, :why2, :why3, :why4, :why5, :root_cause)",
            fields,
        ).lastrowid
        _log(db, actor, role, "log_five_whys", "decision", decision_id, None, {"five_whys_id": fw_id, **fields})
        return {"five_whys_id": fw_id}

    return _run(act)
