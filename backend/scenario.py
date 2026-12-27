"""16-week permanent price shock. Making drains its old pork, flour and cabbage first and pays the rest from week 1;
buying gets the food's share after the passthrough lag, and never the rent, only the energy of any steamer after the first.

Prices start from the saved csvs (cost.load_prices) and the settings, never fred.
"""
import itertools
import math

import cost
from cost import CostError

WEEKS = 16
WEEKS_PER_MONTH = 365.25 / 12 / 7  # calendar average, converts passthrough_lag_months to weeks
SHOCKABLE = ("pork", "flour", "cabbage", "seasoning", "gas", "rent_energy")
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
        if isinstance(s, bool) or not isinstance(s, (int, float)) or not -1 < s <= cost.MAX:
            raise CostError(f"shock {k} must be a fraction > -1 (0.2 = +20%), got {s!r}")
    return {k: shocks.get(k, 0) for k in SHOCKABLE}


def _ingredients(v, p):
    v = {**v, "cabbage_usd_per_lb": p["cabbage"], "other_filling_usd_per_lb": p["seasoning"]}
    return cost._ingredients(v, p["pork"], p["flour"], 1)


def _week_of(weeks):
    """The week stock lasting this long hits zero in. Amounts are typed to 2 decimals, so a hair over a week is a week."""
    return math.ceil(round(weeks, 3))


def run_out(lbs, lbs_per_week):
    """Stock lasts lbs / weekly use; the run-out week is the week it hits zero (None if after the window)."""
    if lbs_per_week == 0:
        return None, None
    weeks = lbs / lbs_per_week
    week = _week_of(weeks)
    return weeks, (week if week <= WEEKS else None)


def weighted_price(week, lbs, lbs_per_week, old, new):
    """Lb-weighted price of what is used in this week: old stock first, then new stock at the shocked price."""
    if lbs_per_week == 0:
        return old
    old_used = min(max(lbs - (week - 1) * lbs_per_week, 0), lbs_per_week)
    return (old_used * old + (lbs_per_week - old_used) * new) / lbs_per_week


def _a_b(f, q1, q2):
    # between bends every cost here is exactly a + b/qty (per-dumpling terms + daily/weekly costs spread over volume)
    f1, f2, k = f(q1), f(q2), q1 / (q2 - q1)
    return (1 + k) * f2 - k * f1, (1 + k) * q1 * (f1 - f2)


def break_even(make, buy, bends=()):
    """Lowest volume (dumplings/day) where make and buy cost the same; None if blank or they never cross.

    bends: the volumes where a cost bends, lowest first (cost.labor_bends). Each stretch between them is solved alone.
    """
    if buy(1) is None:
        return None
    for lo, hi in itertools.pairwise([0, *bends, math.inf]):
        at = lo or (1 if hi == math.inf else hi / 2)
        two = at, min(2 * at, hi)  # both in this stretch
        (am, bm), (ab, bb) = _a_b(make, *two), _a_b(buy, *two)
        if am == ab:
            continue
        q = (bm - bb) / (ab - am)
        near = 1e-9 * (two[1] - at)
        if q > 0 and lo - near <= q <= hi + near:  # a crossing right on a bend counts
            return q
    return None


def _learning(cfg, v, q):
    """Hand labor per dumpling by week (week -> USD or None for today's), and the week 1 vs week 16 summary.
    Machine rate does not learn."""
    mode = cost._mode(cfg)
    if mode != "hand":
        # shortcut: part by hand keeps today's fold rate too; add it here if practice should count for that part
        note = "machine rate does not learn" if mode == "machine" else "learning is only worked out for folding all of it by hand"
        return (lambda w: None), {"status": "not_applicable", "note": note}
    gaps = cost.missing(cfg, cost._assumptions(), cost.LEARNING_KEYS)
    lv = {} if gaps else cost._values(cfg, cost.LEARNING_KEYS)
    made = q * cost.per_good(v, mode)  # the bad ones take time and are practice too

    def rate(w):
        if gaps:
            return v["fold_rate_per_hr"]  # null learning values: no learning, never guessed
        return cost.fold_rate_in_week({**v, **lv}, made, w)

    def labor(w):  # faster folding saves nothing while the minimum shift isn't full
        return v["wage_hr"] * cost.hand_hours(v, made, rate(w)) / q

    def week(w):
        return {"fold_rate_per_hr": rate(w), "hand_labor_per_dumpling": labor(w)}
    summary = {"status": "not_computed", "missing": gaps} if gaps else {"status": "computed"}
    return labor, {**summary, "week_1": week(1), f"week_{WEEKS}": week(WEEKS)}


def _inputs(cfg):
    keys = cost.make_keys(cost._mode(cfg)) + cost.BUY_KEYS + [k for k, _ in INVENTORY.values()]
    return cost._values(cfg, list(dict.fromkeys(keys)))


def _shocked(cfg, v, s, prices):
    """Store prices before and after the shocks, and make and buy cost per dumpling at any volume: today's unless given
    another ingredient cost, gas or rent multiplier, hand labor, or USD to add to buying."""
    old = {"pork": cost._latest(prices, cost.PORK)[1], "flour": cost._latest(prices, cost.FLOUR)[1],
           "cabbage": v["cabbage_usd_per_lb"], "seasoning": v["other_filling_usd_per_lb"]}
    new = {k: p * (1 + s[k]) for k, p in old.items()}
    gas = 1 + s["gas"]  # gas is not stocked: both deliveries move in week 1
    rent = 1 + s["rent_energy"]  # the kitchen is ours, steamers too: the supplier has nothing to pass on
    ing_old, ing_new = _ingredients(v, old), _ingredients(v, new)
    extra = v["passthrough_pct"] * (ing_new - ing_old)
    food = (1 + v["waste_pct"]) * cost.per_good(v, cost._mode(cfg))  # what one you can sell takes

    def make_at(qty, ing=ing_old, gas_mult=1, rent_mult=1, labor=None):
        b = cost.make_cost(cfg, qty, prices)["breakdown"]
        labor = b["labor"] if labor is None else labor
        return ing * food + labor + b["rent_energy"] * rent_mult + b["delivery"] * gas_mult

    def buy_at(qty, add=0, gas_mult=1, rent_mult=1):
        r = cost.buy_cost(cfg, qty, prices)
        if r["per_dumpling"] is None:  # passthrough blank: an end month has no fred data
            return None
        b = r["breakdown"]
        return b["case"] + b["passthrough"] + add + b["delivery"] * gas_mult + b.get("rent_energy", 0) * rent_mult

    return old, new, gas, rent, extra, make_at, buy_at, lambda qty: make_at(qty, ing_new, gas, rent), lambda qty: buy_at(qty, extra, gas, rent)


def long_run(cfg, shocks, prices):
    """(make, buy): cost per dumpling at any volume once old stock is gone and the supplier's lag has passed, at today's
    fold rate. buy gives None when the passthrough is blank. A filled cfg and prices, so nothing here reads the db."""
    return _shocked(cfg, _inputs(cfg), _shocks(shocks), prices)[-2:]


def long_run_parts(cfg, shocks, prices):
    """long_run's costs taken apart: (make, buy), each {part: USD per dumpling} at any volume. The parts add up to the
    cost, and buy gives None when that's blank."""
    v = _inputs(cfg)
    old, new, gas, rent, extra, *_ = _shocked(cfg, v, _shocks(shocks), prices)
    good = cost.per_good(v, cost._mode(cfg))
    alone = {k: _ingredients(v, {**dict.fromkeys(new, 0), k: p}) * (1 + v["waste_pct"]) * good for k, p in new.items()}
    basket = _ingredients(v, old)

    def make_at(qty):
        b = cost.make_cost(cfg, qty, prices)["breakdown"]
        machine = {"machine": cost._machine_fixed(v) / qty} if cost._mode(cfg) != "hand" else {}
        prep = v["wage_hr"] * cost.prep_hours(v, qty * good) / qty
        return {**alone, "folding": b["labor"] - prep - sum(machine.values()), "prep": prep,
                "rent_energy": b["rent_energy"] * rent, "delivery": b["delivery"] * gas, **machine}

    def buy_at(qty):
        b = cost.buy_cost(cfg, qty, prices)["breakdown"]
        if b["passthrough"] is None:
            return None
        # no waste in the food: the supplier's passthrough is figured on the bare basket
        steamers = {"rent_energy": b["rent_energy"] * rent} if "rent_energy" in b else {}
        return {"food": basket + extra, "supplier": b["case"] + b["passthrough"] - basket, "delivery": b["delivery"] * gas, **steamers}

    return make_at, buy_at


def _stock(v, q):
    """What is on hand of each ingredient, how much a week uses, and when it runs out."""
    out = {}
    for k, (inv, g) in INVENTORY.items():
        use = v[g] / cost.GRAMS_PER_LB * q * v["open_days_per_week"]
        weeks, week = run_out(v[inv], use)
        out[k] = {"lbs_on_hand": v[inv], "lbs_per_week": use, "weeks_of_stock": weeks, "run_out_week": week}
    return out


def _change_week(v):
    return math.ceil(v["passthrough_lag_months"] * WEEKS_PER_MONTH) + 1  # first week starting after the lag


def full_hit_week(cfg, shocks, q):
    """First week every cost is at the shocked price: old stock gone and the supplier's price moved. None with no shock."""
    v, s = _inputs(cfg), _shocks(shocks)
    basket = [k for k in (*INVENTORY, "seasoning") if s[k]]
    if not basket:
        return 1 if s["gas"] or s["rent_energy"] else None  # neither is stocked
    left = [_stock(v, q)[k]["weeks_of_stock"] or 0 for k in basket if k in INVENTORY]  # the week stock runs out is still part old price
    return max([_change_week(v), *(_week_of(w) + 1 for w in left)])


def run(shocks=None, qty_per_day=None, config=None):
    cfg = cost._filled(config)
    s = _shocks(shocks)
    q = cost._qty(qty_per_day)
    v = _inputs(cfg)
    prices = cost.load_prices()
    old, new, gas, rent, extra, make_at, buy_at, make_after, buy_after = _shocked(cfg, v, s, prices)
    out, change_week = _stock(v, q), _change_week(v)
    stock, use = ({k: o[f] for k, o in out.items()} for f in ("lbs_on_hand", "lbs_per_week"))
    labor, learning = _learning(cfg, v, q)
    bends = cost.labor_bends(cfg)
    weeks = []
    for w in range(1, WEEKS + 1):
        # no stock of seasoning is counted, so it costs the new price from week 1
        p = {**new, **{k: weighted_price(w, stock[k], use[k], old[k], new[k]) for k in INVENTORY}}
        weeks.append({"week": w, "make_per_dumpling": make_at(q, _ingredients(v, p), gas, rent, labor(w)),
                      "buy_per_dumpling": buy_at(q, extra if w >= change_week else 0, gas, rent)})
    return {
        "qty_per_day": q,
        "shocks": s,
        "weeks": weeks,
        "run_out": out,
        "buy_price_change_week": change_week,
        "break_even_qty": {
            "before": break_even(make_at, buy_at, bends),
            # long run: old inventory gone and the lag passed.
            # shortcut: uses today's fold rate, not the learned one; add learning here if break-even should move with it
            "after": break_even(make_after, buy_after, bends),
        },
        "learning": learning,
        "notes": cost.buy_cost(cfg, q, prices)["notes"],
    }
