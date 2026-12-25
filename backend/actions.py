"""Shop actions. Each is role-checked and appended to the decision log with its inputs, the full config, the
latest csv prices and the cost model's expected result at that moment. The log is never edited (db triggers).
Shop state (mode, machine, recipe, inventory, menu price) lives in the objects, which each action writes
(ontology.record); replaying the log gives the same state (state(), checked in the tests)."""
import json

import cost
import db as dbmod
import ontology
import scenario
from errors import ApiError

ROLES = {"owner", "kitchen_manager", "prep_cook"}
MODES = ("make", "buy")
RECIPE = ("pork_g", "cabbage_g", "wrapper_g", "other_filling_g")
RESPONSES = ("absorb", "raise_menu_price", "change_recipe", "switch_mode")
MOST = 500  # decisions in one copy's log. every page load reads all of it, so an endless one would fill the server's memory


class ActionError(ApiError):
    pass


def _check_role(role, allowed=ROLES):
    if role not in ROLES:
        raise ActionError(f"unknown role {role!r}", 403)
    if role not in allowed:
        raise ActionError(f"role {role!r} may not do this; needs {' or '.join(sorted(allowed))}", 403)


def _require(value, name):
    if not isinstance(value, str) or not value.strip():
        raise ActionError(f"{name} is required")


def _number(inputs, key, strict=False):
    v = inputs.get(key)
    if isinstance(v, bool) or not isinstance(v, (int, float)) or not 0 <= v <= cost.MAX or (strict and v == 0):
        raise ActionError(f"{key} must be a number {'> 0' if strict else '>= 0'}, up to {cost.MAX:,.0f}, got {v!r}")
    return v


def state(db):
    """Current shop state: every logged change, applied in order."""
    s = {}
    for (changes,) in db.execute("SELECT changes_json FROM decisions ORDER BY id"):
        s.update(json.loads(changes))
    return s


def _base_config(db):
    # the objects, on this connection so it sees the action's transaction. no request overrides, so rules like
    # min_pork_share can't be bypassed
    return ontology.config(db)


def _prices():
    prices = cost.load_prices()
    return {s: dict(zip(("date", "value"), cost._latest(prices, s))) for s in prices}


def _cheaper(make, buy):
    if make is None or buy is None:
        return None
    return "make" if make < buy else "buy" if buy < make else "tie"


def costs(cfg, prices=None):
    """Make and buy cost per dumpling at the shop's qty_per_day; missing values are listed, not guessed."""
    keys = cost.make_keys(cost._mode(cfg)) + cost.BUY_KEYS + ["qty_per_day"]
    gaps = cost.missing(cfg, {}, list(dict.fromkeys(keys)))
    if gaps:
        return {"status": "not_computed", "missing": gaps}
    q = cfg["qty_per_day"]
    m, b = cost.make_cost(cfg, q, prices), cost.buy_cost(cfg, q, prices)
    return {"status": "computed", "qty_per_day": q, "make_per_dumpling": m["per_dumpling"],
            "buy_per_dumpling": b["per_dumpling"], "cheaper": _cheaper(m["per_dumpling"], b["per_dumpling"]),
            "notes": b["notes"]}


def expected(cfg, shocks=None):
    prices = cost.load_prices()  # once: the break-even prices many volumes
    out = costs(cfg, prices)
    if out["status"] == "computed":
        out["break_even_qty"] = scenario.break_even(lambda x: cost.make_cost(cfg, x, prices)["per_dumpling"],
                                                    lambda x: cost.buy_cost(cfg, x, prices)["per_dumpling"], cost.labor_bends(cfg))
        if shocks is not None:
            gaps = cost.missing(cfg, {}, [k for k, _ in scenario.INVENTORY.values()])
            out["scenario"] = ({"status": "not_computed", "missing": gaps} if gaps
                               else scenario.run(shocks, cfg["qty_per_day"], cfg))
    return out


# handlers: (state, config, inputs) -> changes to shop state. they validate and never write.

def _buy_machine(st, cfg, inputs):
    if st.get("labor_mode") == "machine":
        raise ActionError("the shop already has a machine")
    return {"labor_mode": "machine"}


def _switch_mode(st, cfg, inputs):
    to = inputs.get("to")
    if to not in MODES:
        raise ActionError(f"to must be make or buy, got {to!r}")
    if st.get("mode") == to:
        raise ActionError(f"the shop is already in {to} mode")
    return {"mode": to}


def _change_recipe(st, cfg, inputs):
    given = {k: inputs[k] for k in RECIPE if k in inputs}
    if not given:
        raise ActionError(f"give at least one of {', '.join(RECIPE)}")
    for k in given:
        _number(given, k)
    changes = {k: v for k, v in given.items() if v != cfg.get(k)}  # an amount left as it was keeps its source
    if not changes:
        raise ActionError("the recipe already has those amounts")
    new = {**cfg, **changes}
    gaps = cost.missing(new, {}, ["pork_g", "cabbage_g", "min_pork_share"])
    if gaps:
        raise ActionError(f"missing assumptions: {', '.join(gaps)} (needed to check the pork share)")
    filling = new["pork_g"] + new["cabbage_g"]
    if filling == 0:
        raise ActionError("pork_g + cabbage_g is 0: no filling")
    share = new["pork_g"] / filling
    if share < new["min_pork_share"]:
        raise ActionError(f"pork share {share:.3f} is below min_pork_share {new['min_pork_share']}")
    return changes


def _order_supplies(st, cfg, inputs):
    ingredient = inputs.get("ingredient")
    if ingredient not in scenario.INVENTORY:
        raise ActionError(f"ingredient must be one of {', '.join(scenario.INVENTORY)}, got {ingredient!r}")
    lbs = _number(inputs, "lbs", strict=True)
    key = scenario.INVENTORY[ingredient][0]
    if cfg.get(key) is None:
        raise ActionError(f"{key} is unknown (null): count what is on hand and set it in assumptions.json first")
    return {key: _number({key: cfg[key] + lbs}, key)}  # the models refuse more than this, for good


def _raise_menu_price(st, cfg, inputs):
    price = _number(inputs, "menu_price_per_dumpling", strict=True)
    if cfg.get("menu_price_per_dumpling") is not None and price <= cfg["menu_price_per_dumpling"]:
        raise ActionError(f"{price} is not a raise from {cfg['menu_price_per_dumpling']}")
    return {"menu_price_per_dumpling": price}


RESPONSE_HANDLERS = {"absorb": lambda st, cfg, inputs: {}, "raise_menu_price": _raise_menu_price,
                     "change_recipe": _change_recipe, "switch_mode": _switch_mode}


def _respond_to_shock(st, cfg, inputs):
    scenario._shocks(inputs.get("shocks"))  # validated here; the 16-week run goes in the expected result
    response = inputs.get("response")
    if response not in RESPONSES:
        raise ActionError(f"response must be one of {', '.join(RESPONSES)}, got {response!r}")
    return RESPONSE_HANDLERS[response](st, cfg, inputs)


def _propose_change(st, cfg, inputs):
    target = inputs.get("action")
    if target not in HANDLERS or target == "propose_change":
        choices = ", ".join(a for a in HANDLERS if a != "propose_change")
        raise ActionError(f"action must be one of {choices}, got {target!r}")
    if not isinstance(inputs.get("inputs", {}), dict):
        raise ActionError("inputs must be an object")
    return {}  # changes nothing until the owner approves


HANDLERS = {"buy_machine": _buy_machine, "switch_mode": _switch_mode, "respond_to_shock": _respond_to_shock,
            "change_recipe": _change_recipe, "order_supplies": _order_supplies, "propose_change": _propose_change}


def _run(fn):
    """One transaction: fn raises -> rollback, nothing changes."""
    db = dbmod.get_db(write=True)
    try:
        with db:
            db.execute("BEGIN IMMEDIATE")  # validation reads and the log write see the same state
            return fn(db)
    finally:
        db.close()


def _append(db, action, role, reason, status, inputs, changes, cfg, expected_result, proposal_id=None):
    if db.execute("SELECT count(*) FROM decisions").fetchone()[0] >= MOST:
        raise ActionError(f"this copy's log is full at {MOST} decisions: press Start over for a new one", 409)
    return db.execute(
        "INSERT INTO decisions (action, role, reason, status, proposal_id, inputs_json, changes_json, config_json,"
        " prices_json, expected_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        (action, role, reason, status, proposal_id, json.dumps(inputs), json.dumps(changes), json.dumps(cfg),
         json.dumps(_prices()), json.dumps(expected_result)),
    ).lastrowid


def _perform(db, action, role, reason, inputs, proposal_id=None):
    _check_role(role, ontology.allowed(db, action))  # the can_do links
    _require(reason, "reason")
    if not isinstance(inputs, dict):
        raise ActionError("inputs must be an object")
    base = _base_config(db)
    changes = HANDLERS[action](base, base, inputs)  # base holds mode and labor_mode once decided
    cfg = {**base, **changes}  # the config the decision leads to
    exp = expected(cfg, (inputs.get("shocks") or {}) if action == "respond_to_shock" else None)
    status = "proposed" if action == "propose_change" else "applied"
    decision_id = _append(db, action, role, reason, status, inputs, changes, cfg, exp, proposal_id)
    changed = ontology.record(db, decision_id, action, inputs, changes, base)
    return {"decision_id": decision_id, "status": status, "changes": changes, "changed": changed, "expected": exp}


def act(action, role, reason, inputs=None):
    if action not in HANDLERS:
        raise ActionError(f"unknown action {action!r}", 404)
    return _run(lambda db: _perform(db, action, role, reason, {} if inputs is None else inputs))


def proposal_status(db, proposal_id):
    r = db.execute("SELECT status FROM decisions WHERE proposal_id = ?", (proposal_id,)).fetchone()
    return "proposed" if r is None else "rejected" if r["status"] == "rejected" else "approved"


def _open_proposal(db, proposal_id, role, reason):
    _check_role(role, ontology.allowed(db, "propose_change", "can_approve"))
    _require(reason, "reason")
    p = db.execute("SELECT * FROM decisions WHERE id = ? AND action = 'propose_change'", (proposal_id,)).fetchone()
    if p is None:
        raise ActionError(f"proposal {proposal_id} not found", 404)
    if proposal_status(db, proposal_id) != "proposed":
        raise ActionError(f"proposal {proposal_id} was already {proposal_status(db, proposal_id)}", 409)
    return json.loads(p["inputs_json"])


def approve(proposal_id, role, reason):
    """Owner applies the proposal as its action; that logged action points back at the proposal."""
    def go(db):
        p = _open_proposal(db, proposal_id, role, reason)
        return _perform(db, p["action"], role, reason, p.get("inputs", {}), proposal_id)
    return _run(go)


def reject(proposal_id, role, reason):
    def go(db):
        p = _open_proposal(db, proposal_id, role, reason)
        cfg = _base_config(db)
        decision_id = _append(db, "reject_proposal", role, reason, "rejected", p, {}, cfg, expected(cfg), proposal_id)
        changed = ontology.record(db, decision_id, "reject_proposal", p, {}, cfg)
        return {"decision_id": decision_id, "status": "rejected", "changed": changed}
    return _run(go)


def review(decision_id):
    """Saved expected vs actual (same config, today's csv prices) cost per dumpling; flags a flipped cheaper side."""
    conn = dbmod.get_db()
    try:
        d = conn.execute("SELECT * FROM decisions WHERE id = ?", (decision_id,)).fetchone()
    finally:
        conn.close()
    if d is None:
        raise ActionError(f"decision {decision_id} not found", 404)
    then = json.loads(d["expected_json"])
    if then["status"] != "computed":
        raise ActionError(f"decision {decision_id} has no expected result to review: missing {', '.join(then['missing'])}")
    now = costs(json.loads(d["config_json"]))
    if now["status"] != "computed":  # a value the model needs now was added after this decision was saved
        raise ActionError(f"decision {decision_id} was saved before the model used {', '.join(now['missing'])}, "
                          "so it can't be rechecked the same way")

    def side(k):
        e, a = then[k], now[k]
        return {"expected": e, "actual": a, "difference": None if e is None or a is None else a - e}
    return {"decision_id": decision_id, "action": d["action"], "qty_per_day": then["qty_per_day"],
            "make": side("make_per_dumpling"), "buy": side("buy_per_dumpling"),
            "cheaper_then": then["cheaper"], "cheaper_now": now["cheaper"], "flipped": then["cheaper"] != now["cheaper"],
            "prices_then": json.loads(d["prices_json"]), "prices_now": _prices(), "notes": now["notes"]}


def _break_even(cfg, ways):
    """Where the cheaper way of folding costs the same as buying, dumplings a day. A way's own break-even
    counts only if the other way isn't already cheaper than buying there."""
    prices = cost.load_prices()
    for q, way in sorted((e["break_even_qty"], w) for w, e in ways.items() if e["break_even_qty"] is not None):
        buy = cost.buy_cost(cfg, q, prices)["per_dumpling"]
        if all(cost.make_cost({**cfg, "labor_mode": w}, q, prices)["per_dumpling"] > buy - 1e-9 for w in ways if w != way):
            return q
    return None


def summary():
    """Whether the shop makes or buys, how it folds, and where making starts to beat buying: the cheaper way to fold, and by hand alone."""
    conn = dbmod.get_db()
    try:
        cfg = _base_config(conn)
    finally:
        conn.close()
    exp = {w: expected({**cfg, "labor_mode": w}) for w in cost.LABOR_MODES}
    ways = {w: e for w, e in exp.items() if e["status"] == "computed"}
    return {
        "mode": cfg["mode"],
        "labor_mode": cost._mode(cfg),
        "break_even_qty": _break_even(cfg, ways),
        "hand": {"break_even_qty": exp["hand"].get("break_even_qty")},
    }
