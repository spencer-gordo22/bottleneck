"""Make vs buy cost per good part, total order cost, on-time, and a volume sweep for break-even.

Every number comes from config or data/assumptions.json (via simulator.ASSUMPTIONS_PATH), never from here.
"""
import json

import db as dbmod
import simulator
from errors import ApiError


class CostError(ApiError):
    pass


BUY_KEYS = ["cny_per_usd", "duty", "freight", "inspection_cost", "freight_days"]


def _assumptions():
    return json.loads(simulator.ASSUMPTIONS_PATH.read_text())


def required_make_keys(cfg, assumptions):
    mode = cfg.get("layup_mode", "manual")
    return simulator.required_keys(cfg, assumptions) + [
        "material_cost", f"layup_{mode}_cost", "labor_rate", "machine_rate", "tooling_cost"]


def missing(cfg, assumptions, keys):
    return [k for k in keys if cfg.get(k) is None and assumptions.get(k, {}).get("value") is None]


def _lookup(cfg):
    assumptions = _assumptions()

    def need(key, minimum=0):
        v = cfg.get(key)
        if v is None:
            v = assumptions.get(key, {}).get("value")
        if v is None:
            raise CostError(f"missing assumption: {key} (not in config, and assumptions.json {key}.value is null)")
        if isinstance(v, bool) or not isinstance(v, (int, float)) or v < minimum:
            raise CostError(f"{key} must be a number >= {minimum}, got {v!r}")
        return v

    return need


def _order(order_id):
    conn = dbmod.get_db()
    try:
        order = conn.execute("SELECT * FROM orders WHERE id = ?", (order_id,)).fetchone()
    finally:
        conn.close()
    if order is None:
        raise CostError(f"order {order_id} not found", 404)
    return order


def make_cost(order_id, config=None, seed=0, qty=None):
    cfg = config or {}
    order = _order(order_id)
    needed = order["qty_accepted_needed"] if qty is None else qty
    need = _lookup(cfg)
    sim = simulator.run(order_id, cfg, seed, qty=needed)
    busy_hr = {s: m / 60 for s, m in sim["busy_minutes"].items()}
    mode = cfg.get("layup_mode", "manual")
    started = sim["parts_started"]

    breakdown = {
        "material": need("material_cost") * started,  # scrapped parts used material too
        "layup": need(f"layup_{mode}_cost") * started,
        "trim_labor": need("labor_rate") * busy_hr["trim"] if "trim" in busy_hr else 0.0,
        "inspect_labor": need("labor_rate") * busy_hr["inspect"],
        "oven": need("machine_rate") * busy_hr["cure"],
        "tooling": need("tooling_cost"),
    }
    total = sum(breakdown.values())
    return {
        "qty": needed,
        "total_cost": total,
        "cost_per_good_part": total / needed,
        "breakdown": breakdown,
        "days": sim["days_to_finish"],
        "due_days": order["due_days"],
        "on_time": sim["days_to_finish"] <= order["due_days"],
        "parts_started": started,
        "bottleneck": sim["bottleneck"],
        "good_parts_per_day": sim["good_parts_per_day"],
    }


def buy_cost(order_id, quote_id, config=None, qty=None):
    cfg = config or {}
    order = _order(order_id)
    needed = order["qty_accepted_needed"] if qty is None else qty
    need = _lookup(cfg)
    conn = dbmod.get_db()
    try:
        quote = conn.execute("SELECT * FROM supplier_quotes WHERE id = ?", (quote_id,)).fetchone()
    finally:
        conn.close()
    if quote is None:
        raise CostError(f"quote {quote_id} not found", 404)
    tiers = json.loads(quote["price_tiers_json"])
    if not tiers:
        raise CostError(f"quote {quote_id} has no price tiers")
    if quote["lead_days"] is None:
        raise CostError(f"quote {quote_id} lead_days is null: verify the listing first")

    # shortcut: null moq is treated as no moq beyond the smallest tier qty; set moq when verifying
    buy_qty = max(needed, quote["moq"] or 0, tiers[0]["qty"])
    price_cny = [t["price"] for t in tiers if t["qty"] <= buy_qty][-1]  # tiers are sorted by qty
    unit_usd = price_cny / need("cny_per_usd", minimum=1e-9)
    landed = unit_usd * (1 + need("duty")) + need("freight") + need("inspection_cost")
    total = landed * buy_qty  # every bought part is accepted (user decision)
    days = quote["lead_days"] + need("freight_days")
    return {
        "qty": needed,
        "buy_qty": buy_qty,
        "unit_price_cny": price_cny,
        "landed_cost_per_part": landed,
        "total_cost": total,
        "cost_per_good_part": total / needed,
        "days": days,
        "due_days": order["due_days"],
        "on_time": days <= order["due_days"],
        "verified_landed_cost": {"low": quote["landed_cost_low"], "high": quote["landed_cost_high"]},
    }


def predict_make(order_id, config=None):
    """Prediction saved with a make decision; missing values are listed, not guessed."""
    cfg = config or {}
    assumptions = _assumptions()
    gaps = missing(cfg, assumptions, required_make_keys(cfg, assumptions))
    if gaps:
        return {"status": "not_computed", "missing": gaps}
    seed = cfg.get("seed", 0)
    r = make_cost(order_id, cfg, seed)
    return {"status": "computed", "days_to_finish": r["days"], "good_parts_per_day": r["good_parts_per_day"],
            "bottleneck": r["bottleneck"], "cost_per_good_part": r["cost_per_good_part"],
            "total_cost": r["total_cost"], "on_time": r["on_time"], "seed": seed}


def predict_buy(order_id, quote_id, lead_days):
    """Prediction saved with a buy decision; buying has no line, so no rate or bottleneck."""
    gaps = missing({}, _assumptions(), BUY_KEYS) + (["quote.lead_days"] if lead_days is None else [])
    if gaps:
        return {"status": "not_computed", "missing": gaps}
    r = buy_cost(order_id, quote_id)
    return {"status": "computed", "days_to_finish": r["days"], "good_parts_per_day": None, "bottleneck": None,
            "cost_per_good_part": r["cost_per_good_part"], "total_cost": r["total_cost"], "on_time": r["on_time"]}


def compare(order_id, quote_id, config=None, seed=0, qty=None):
    buy = buy_cost(order_id, quote_id, config, qty)  # first: unknown quote is a 404, not a missing make value
    make = make_cost(order_id, config, seed, qty)
    m, b = make["cost_per_good_part"], buy["cost_per_good_part"]
    return {"qty": make["qty"], "make": make, "buy": buy,
            "cheaper": "make" if m < b else "buy" if b < m else "tie"}


def crossings(points):
    """points: [(qty, make_per_part - buy_per_part)] sorted by qty -> break-even qtys, linearly interpolated."""
    out = []
    for (q0, d0), (q1, d1) in zip(points, points[1:]):
        if d0 == 0:
            out.append(q0)
        elif d0 * d1 < 0:
            out.append(q0 + (q1 - q0) * d0 / (d0 - d1))
    if points and points[-1][1] == 0:
        out.append(points[-1][0])
    return out


def sweep(order_id, quote_id, config=None, seed=0, quantities=()):
    if not quantities or not isinstance(quantities, (list, tuple)):
        raise CostError("quantities is required: pass the volumes to sweep")
    if not all(isinstance(q, int) and not isinstance(q, bool) and q >= 1 for q in quantities):
        raise CostError(f"quantities must be whole numbers >= 1, got {quantities!r}")
    qs = sorted(set(quantities))
    rows = [compare(order_id, quote_id, config, seed, q) for q in qs]
    diffs = [(r["qty"], r["make"]["cost_per_good_part"] - r["buy"]["cost_per_good_part"]) for r in rows]
    return {
        "points": [{"qty": r["qty"], "make_per_part": r["make"]["cost_per_good_part"],
                    "buy_per_part": r["buy"]["cost_per_good_part"], "cheaper": r["cheaper"],
                    "make_on_time": r["make"]["on_time"], "buy_on_time": r["buy"]["on_time"]} for r in rows],
        "break_even_qty": crossings(diffs),
    }
