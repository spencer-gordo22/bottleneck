"""Shop actions. Each is role-checked and appended to the decision log with its inputs, the full config, the
latest csv prices and the cost model's expected result at that moment (a suggestion's: if it were approved). The log is never edited (db triggers).
Shop state (mode, machine, recipe, pork rule, inventory, menu price) lives in the objects, which each action writes
(ontology.record); replaying the log gives the same state (state(), checked in the tests)."""
import json
import math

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


def _require(reason):
    if not isinstance(reason, str) or not reason.strip():
        raise ActionError("a reason is needed: say why")


def _number(inputs, key, strict=False, most=cost.MAX):
    v = inputs.get(key)
    if isinstance(v, bool) or not isinstance(v, (int, float)) or not 0 <= v <= most or (strict and v == 0):
        raise ActionError(f"{key} must be a number {'above 0, up to' if strict else 'from 0 to'} {most:,.0f}")
    return v


def state(db):
    """Current shop state: every logged change, applied in order."""
    s = {}
    for (changes,) in db.execute("SELECT changes_json FROM decisions ORDER BY id"):
        s.update(json.loads(changes))
    return s


def _base_config(db):
    # the objects, on this connection so it sees the action's transaction. no request overrides, so the pork rule
    # is the one on its object now, and can't be bypassed
    return ontology.config(db)


def _prices():
    prices = cost.load_prices()
    return {s: dict(zip(("date", "value"), cost._latest(prices, s))) for s in prices}


def _cheaper(make, buy):
    if make is None or buy is None:
        return None
    return "make" if make < buy else "buy" if buy < make else "tie"


def costs(cfg, prices):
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
    also = inputs.get("also_make") and st.get("mode") != "make"  # one that makes its own already just gets the machine
    return {"labor_mode": "machine", **({"mode": "make"} if also else {})}


def _switch_mode(st, cfg, inputs):
    to = inputs.get("to")
    if to not in MODES:
        raise ActionError(f"to must be make or buy, got {to!r}")
    if st.get("mode") == to:
        raise ActionError(f"the shop already {'buys frozen' if to == 'buy' else 'makes its own'}")
    return {"mode": to}


def _change_recipe(st, cfg, inputs):
    given = {k: inputs[k] for k in RECIPE if k in inputs}
    if not given:
        raise ActionError("nothing changed: give at least one new amount")
    for k in given:
        _number(given, k)
    changes = {k: v for k, v in given.items() if v != cfg.get(k)}  # an amount left as it was keeps its source
    if not changes:
        raise ActionError("the recipe already has those amounts")
    new = {**cfg, **changes}
    gaps = cost.missing(new, {}, ["pork_g", "cabbage_g", "other_filling_g", "min_pork_share"])
    if gaps:
        raise ActionError(f"missing assumptions: {', '.join(gaps)} (needed to check the pork share)")
    filling = new["pork_g"] + new["cabbage_g"] + new["other_filling_g"]  # all of it, or more seasoning would get around the rule
    if filling == 0:
        raise ActionError("a dumpling needs some filling")
    share = new["pork_g"] / filling
    if share < new["min_pork_share"]:
        raise ActionError(f"that filling is {math.floor(share * 1000) // 10}% pork, and you allow {new['min_pork_share'] * 100:g}% at least")
    return changes


def _change_rule(st, cfg, inputs):
    least = _number(inputs, "min_pork_share", most=1)
    if least == cfg.get("min_pork_share"):
        raise ActionError(f"you allow {least * 100:g}% pork at least already")
    return {"min_pork_share": least}  # the recipe may be under it now: _change_recipe checks the next change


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
        raise ActionError(f"the new menu price has to be above today's ${cfg['menu_price_per_dumpling']:,.2f}")
    return {"menu_price_per_dumpling": price}


RESPONSE_HANDLERS = {"absorb": lambda st, cfg, inputs: {}, "raise_menu_price": _raise_menu_price,
                     "change_recipe": _change_recipe, "switch_mode": _switch_mode}


def _respond_to_shock(st, cfg, inputs):
    shocks = scenario._shocks(inputs.get("shocks"))  # validated here; the 16-week run goes in the expected result
    response = inputs.get("response")
    if response not in RESPONSES:
        raise ActionError(f"response must be one of {', '.join(RESPONSES)}, got {response!r}")
    if response == "absorb" and not any(shocks.values()):  # a new menu price or recipe is still a change without one
        raise ActionError("nothing to respond to: change a price at the top first")
    return RESPONSE_HANDLERS[response](st, cfg, inputs)


def _propose_change(st, cfg, inputs):
    target = inputs.get("action")
    if target not in HANDLERS or target == "propose_change":
        choices = ", ".join(a for a in HANDLERS if a != "propose_change")
        raise ActionError(f"action must be one of {choices}, got {target!r}")
    suggested = inputs.get("inputs", {})
    if not isinstance(suggested, dict):
        raise ActionError("inputs must be an object")
    HANDLERS[target](st, cfg, suggested)  # refused now if the owner couldn't do it either
    return {}  # changes nothing until the owner approves


HANDLERS = {"buy_machine": _buy_machine, "switch_mode": _switch_mode, "respond_to_shock": _respond_to_shock,
            "change_recipe": _change_recipe, "change_rule": _change_rule, "order_supplies": _order_supplies,
            "propose_change": _propose_change}


def _run(fn, request_id, *asked):
    """One transaction: fn raises -> rollback, nothing changes. A request_id that was saved before gets the answer it got then,
    or a refusal if it asks for something else now."""
    asked = json.dumps(asked, sort_keys=True)
    db = dbmod.get_db(write=True)
    try:
        with db:
            db.execute("BEGIN IMMEDIATE")  # validation reads and the log write see the same state
            before = db.execute("SELECT asked, answer FROM answers WHERE request_id = ?", (request_id,)).fetchone()
            if before:
                answer = json.loads(before["answer"])
                if before["asked"] != asked:
                    raise ActionError(f"your first try did go through, as decision #{answer['decision_id']}: to change more, cancel and open the form again", 409)
                return answer
            out = fn(db)
            if request_id is not None:
                db.execute("INSERT INTO answers (request_id, asked, answer) VALUES (?, ?, ?)", (request_id, asked, json.dumps(out)))
            return out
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
    _require(reason)
    if not isinstance(inputs, dict):
        raise ActionError("inputs must be an object")
    base = _base_config(db)
    changes = HANDLERS[action](base, base, inputs)  # base holds mode and labor_mode once decided
    cfg = {**base, **changes}  # the config the decision leads to
    does, given, then = action, inputs, cfg
    if action == "propose_change":  # its forecast is the one the owner's own action would save now; cfg stays the shop as it is
        does, given = inputs["action"], inputs.get("inputs", {})
        then = {**base, **HANDLERS[does](base, base, given)}
    exp = expected(then, (given.get("shocks") or {}) if does == "respond_to_shock" else None)
    status = "proposed" if action == "propose_change" else "applied"
    decision_id = _append(db, action, role, reason, status, inputs, changes, cfg, exp, proposal_id)
    changed = ontology.record(db, decision_id, action, inputs, changes, base)
    return {"decision_id": decision_id, "status": status, "changes": changes, "changed": changed, "expected": exp}


def act(action, role, reason, inputs=None, request_id=None):
    if action not in HANDLERS:
        raise ActionError(f"unknown action {action!r}", 404)
    return _run(lambda db: _perform(db, action, role, reason, {} if inputs is None else inputs), request_id, action, role, reason, inputs)


def proposal_status(db, proposal_id):
    r = db.execute("SELECT status FROM decisions WHERE proposal_id = ?", (proposal_id,)).fetchone()
    return "proposed" if r is None else "rejected" if r["status"] == "rejected" else "approved"


def _open_proposal(db, proposal_id, role, reason):
    _check_role(role, ontology.allowed(db, "propose_change", "can_approve"))
    _require(reason)
    p = db.execute("SELECT * FROM decisions WHERE id = ? AND action = 'propose_change'", (proposal_id,)).fetchone()
    if p is None:
        raise ActionError(f"suggestion #{proposal_id} not found", 404)
    status = proposal_status(db, proposal_id)
    if status != "proposed":
        raise ActionError(f"suggestion #{proposal_id} was already {'turned down' if status == 'rejected' else status}", 409)
    return json.loads(p["inputs_json"])


def approve(proposal_id, role, reason, request_id=None):
    """Owner applies the proposal as its action; that logged action points back at the proposal."""
    def go(db):
        p = _open_proposal(db, proposal_id, role, reason)
        return _perform(db, p["action"], role, reason, p.get("inputs", {}), proposal_id)
    return _run(go, request_id, "approve", proposal_id, role, reason)


def reject(proposal_id, role, reason, request_id=None):
    def go(db):
        p = _open_proposal(db, proposal_id, role, reason)
        cfg = _base_config(db)
        decision_id = _append(db, "reject_proposal", role, reason, "rejected", p, {}, cfg, expected(cfg), proposal_id)
        changed = ontology.record(db, decision_id, "reject_proposal", p, {}, cfg)
        return {"decision_id": decision_id, "status": "rejected", "changed": changed}
    return _run(go, request_id, "reject", proposal_id, role, reason)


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
