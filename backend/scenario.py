"""16-week permanent price shock. Make drains old inventory first; buy gets the shock after the passthrough lag.

Prices start from the saved csvs (cost.load_prices), never fred.
"""
import math

import cost
from cost import CostError

WEEKS = 16
WEEKS_PER_MONTH = 365.25 / 12 / 7  # calendar average, converts passthrough_lag_months to weeks
SHOCKABLE = ("pork", "flour", "cabbage", "gas")
INVENTORY = {"pork": ("inventory_pork_lbs", "pork_g"),
             "flour": ("inventory_flour_lbs", "wrapper_g"),
             "cabbage": ("inventory_cabbage_lbs", "cabbage_g")}


def _shocks(shocks):
    shocks = shocks or {}
    if not isinstance(shocks, dict):
        raise CostError('shocks must be an object like {"pork": 0.2}')
    bad = [k for k in shocks if k not in SHOCKABLE]
    if bad:
        raise CostError(f"unknown shock {', '.join(bad)}: use {', '.join(SHOCKABLE)}")
    for k, s in shocks.items():
        if isinstance(s, bool) or not isinstance(s, (int, float)) or s <= -1:
            raise CostError(f"shock {k} must be a fraction > -1 (0.2 = +20%), got {s!r}")
    return {k: shocks.get(k, 0) for k in SHOCKABLE}


def _ingredients(v, p):
    return cost._ingredients({**v, "cabbage_usd_per_lb": p["cabbage"]}, p["pork"], p["flour"], 1)


def run_out(lbs, lbs_per_week):
    """Stock lasts lbs / weekly use; the run-out week is the week it hits zero (None if after the window)."""
    if lbs_per_week == 0:
        return None, None
    weeks = lbs / lbs_per_week
    return weeks, (math.ceil(weeks) if weeks <= WEEKS else None)


def weighted_price(week, lbs, lbs_per_week, old, new):
    """Lb-weighted price of what is used in this week: old stock first, then new stock at the shocked price."""
    if lbs_per_week == 0:
        return old
    old_used = min(max(lbs - (week - 1) * lbs_per_week, 0), lbs_per_week)
    return (old_used * old + (lbs_per_week - old_used) * new) / lbs_per_week


def _a_b(f, q):
    # between bends every cost here is exactly a + b/qty (per-dumpling terms + daily/weekly costs spread over volume)
    f1, f2 = f(q), f(2 * q)
    return 2 * f2 - f1, 2 * q * (f1 - f2)


def break_even(make, buy, bend=None):
    """Lowest volume (dumplings/day) where make and buy cost the same; None if blank or they never cross.

    bend: the volume where a hand folder's minimum shift is full (cost.shift_volume). Each side of it is solved alone.
    """
    if buy(1) is None:
        return None
    for lo, hi in [(0, bend), (bend, math.inf)] if bend else [(0, math.inf)]:
        at = lo or (1 if hi == math.inf else hi / 2)  # at and 2 * at are both on this side of the bend
        (am, bm), (ab, bb) = _a_b(make, at), _a_b(buy, at)
        if am == ab:
            continue
        q = (bm - bb) / (ab - am)
        if q > 0 and lo * (1 - 1e-9) <= q <= hi * (1 + 1e-9):  # a crossing right on the bend counts
            return q
    return None


def _learning(cfg, v, q):
    """Hand labor per dumpling by week (week -> USD or None for today's), and the week 1 vs week 16 summary.

    The count starts at first_batch in week 1 and each week uses the rate at its start. Machine rate does not learn.
    """
    if cost._mode(cfg) == "machine":
        return (lambda w: None), {"status": "not_applicable", "note": "machine rate does not learn"}
    gaps = cost.missing(cfg, cost._assumptions(), cost.LEARNING_KEYS)
    lv = {} if gaps else cost._values(cfg, cost.LEARNING_KEYS)

    def rate(w):
        if gaps:
            return v["fold_rate_per_hr"]  # null learning values: no learning, never guessed
        folded = lv["first_batch"] + q * v["open_days_per_week"] * (w - 1)
        return cost.learned_fold_rate(v["fold_rate_per_hr"], folded, lv["first_batch"], lv["learning_rate"])

    def labor(w):  # faster folding saves nothing while the minimum shift isn't full
        return v["wage_hr"] * cost.hand_hours(v, q, rate(w)) / q

    def week(w):
        return {"fold_rate_per_hr": rate(w), "hand_labor_per_dumpling": labor(w)}
    summary = {"status": "not_computed", "missing": gaps} if gaps else {"status": "computed"}
    return labor, {**summary, "week_1": week(1), f"week_{WEEKS}": week(WEEKS)}


def run(shocks=None, qty_per_day=None, config=None):
    cfg = cost._filled(config)
    s = _shocks(shocks)
    q = cost._qty(qty_per_day)
    keys = cost.make_keys(cost._mode(cfg)) + cost.BUY_KEYS + [k for k, _ in INVENTORY.values()]
    v = cost._values(cfg, list(dict.fromkeys(keys)))
    prices = cost.load_prices()
    old = {"pork": cost._latest(prices, cost.PORK)[1], "flour": cost._latest(prices, cost.FLOUR)[1],
           "cabbage": v["cabbage_usd_per_lb"]}
    new = {k: p * (1 + s[k]) for k, p in old.items()}
    gas = 1 + s["gas"]  # gas is not stocked: both deliveries move in week 1
    ing_old, ing_new = _ingredients(v, old), _ingredients(v, new)
    if ing_old == 0:
        raise CostError("ingredient basket costs 0: cannot measure a price move")
    buy_now = cost.buy_cost(cfg, q, prices)
    extra = buy_now["breakdown"]["case"] * v["passthrough_pct"] * (ing_new / ing_old - 1)
    change_week = math.ceil(v["passthrough_lag_months"] * WEEKS_PER_MONTH) + 1  # first week starting after the lag

    def make_at(qty, ing=ing_old, gas_mult=1, labor=None):
        b = cost.make_cost(cfg, qty, prices)["breakdown"]
        labor = b["labor"] if labor is None else labor
        return ing * (1 + v["waste_pct"]) + labor + b["rent_energy"] + b["delivery"] * gas_mult

    def buy_at(qty, add=0, gas_mult=1):
        r = cost.buy_cost(cfg, qty, prices)
        if r["per_dumpling"] is None:  # passthrough blank: an end month has no fred data
            return None
        b = r["breakdown"]
        return b["case"] + b["passthrough"] + add + b["delivery"] * gas_mult

    use = {k: v[g] / cost.GRAMS_PER_LB * q * v["open_days_per_week"] for k, (_, g) in INVENTORY.items()}
    stock = {k: v[inv] for k, (inv, _) in INVENTORY.items()}
    out = {}
    for k in INVENTORY:
        weeks, week = run_out(stock[k], use[k])
        out[k] = {"lbs_on_hand": stock[k], "lbs_per_week": use[k], "weeks_of_stock": weeks, "run_out_week": week}

    labor, learning = _learning(cfg, v, q)
    bend = cost.shift_volume(cfg)
    weeks = []
    for w in range(1, WEEKS + 1):
        p = {k: weighted_price(w, stock[k], use[k], old[k], new[k]) for k in INVENTORY}
        weeks.append({"week": w, "make_per_dumpling": make_at(q, _ingredients(v, p), gas, labor(w)),
                      "buy_per_dumpling": buy_at(q, extra if w >= change_week else 0, gas)})
    return {
        "qty_per_day": q,
        "shocks": s,
        "weeks": weeks,
        "run_out": out,
        "buy_price_change_week": change_week,
        "break_even_qty": {
            "before": break_even(make_at, buy_at, bend),
            # long run: old inventory gone and the lag passed.
            # shortcut: uses today's fold rate, not the learned one; add learning here if break-even should move with it
            "after": break_even(lambda x: make_at(x, ing_new, gas), lambda x: buy_at(x, extra, gas), bend),
        },
        "learning": learning,
        "notes": buy_now["notes"],
    }
