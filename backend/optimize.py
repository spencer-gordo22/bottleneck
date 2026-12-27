"""The best plan: buy frozen, make by hand, with a machine or with both, at a volume, menu price and price shock.

Costs are the long run after a shock (old stock gone, supplier's lag passed), worked out by cost.py and scenario.py.
"""
import math

import cost
import scenario
from cost import CostError

METHODS = ("buy", "hand", "machine", "mixed")  # when two cost the same, the first one
SHOCKS = {"pork": "pork", "flour": "flour", "cabbage": "cabbage", "seasoning": "seasoning",
          "fuel": "gas", "rent_energy": "rent_energy"}  # names here -> names in scenario.py
SHOCK_PCT = (-90, 300)
MOST_A_DAY = 10_000  # as far up as we look for a volume that covers the rent
SWEEP = [*range(5, 201, 5), *range(-5, -51, -5)]  # spikes first, then drops


def _number(name, x, ok, need):
    if isinstance(x, bool) or not isinstance(x, (int, float)) or not abs(x) <= cost.MAX or not ok(x):
        raise CostError(f"{name} must be a number {need}")
    return x


def _shocks(shocks):
    shocks = {} if shocks is None else shocks
    if not isinstance(shocks, dict):
        raise CostError('shocks must be an object like {"pork": 20}, in %')
    bad = [k for k in shocks if k not in SHOCKS]
    if bad:
        raise CostError(f"unknown shock {', '.join(bad)}: use {', '.join(SHOCKS)}")
    lo, hi = SHOCK_PCT
    return {k: _number(f"shock {k}", shocks.get(k, 0), lambda x: lo <= x <= hi, f"from {lo} to {hi} (20 = +20%)") for k in SHOCKS}


def _fractions(shocks):
    return {SHOCKS[k]: x / 100 for k, x in shocks.items()}


def _ways(cfg):
    """The ways of making: mixed is one only when hand_share is a real split, not none or all of it by hand."""
    return [w for w in cost.LABOR_KEYS if cost._mode({**cfg, "labor_mode": w}) == w]


def _long_run(cfg, prices, shocks, of=scenario.long_run):
    """{method: its cost per dumpling at any volume, or the parts of it} under the shocks, in %. None for mixed without a split."""
    ways = {w: of({**cfg, "labor_mode": w}, _fractions(shocks), prices) for w in _ways(cfg)}
    return {"buy": ways["hand"][1], "mixed": lambda qty: None, **{w: make for w, (make, _) in ways.items()}}


def _ranked(costs):
    """Methods from cheapest up; one is left out when its cost is blank."""
    return sorted((m for m in METHODS if costs[m] is not None), key=costs.get)


def _under(sides, best, q, bends):
    """The nearest volume below q where another plan starts to win, and which. None if none does, down to 1 a day."""
    points = sorted({q, *(x for x in (1, *bends) if 1 <= x < q)}, reverse=True)
    others = [m for m in METHODS if m != best and sides[m](q) is not None]
    for hi, lo in zip(points, points[1:]):
        found = []
        for m in others:
            # a whole day's costs are straight lines between the bends, so where two of them cross is exact
            at_hi, at_lo = (x * (sides[m](x) - sides[best](x)) for x in (hi, lo))
            if at_hi >= 0 > at_lo:
                found.append((hi - (hi - lo) * at_hi / (at_hi - at_lo), m))
        if found:
            qty, to = max(found)
            return {"qty": qty, "to": to}
    return None


def _covers(side, price, need, bends):
    """The fewest whole dumplings a day, up to MOST_A_DAY, that earn need USD a day made this way. None if none do."""
    if side(1) is None:
        return None
    points = [1, *(x for x in bends if 1 < x < MOST_A_DAY), MOST_A_DAY]
    for lo, hi in zip(points, points[1:]):
        lo, hi = math.ceil(lo), math.floor(hi)  # the whole volumes between two bends: a day's profit is a straight line there
        if lo > hi:
            continue
        # what's still missing. it can grow again at a bend, where the day takes one folder more
        at_lo, at_hi = (need - (price - side(x)) * x for x in (lo, hi))
        if at_lo <= 1e-9:
            return lo
        if at_hi <= 1e-9:
            return math.ceil(lo + (hi - lo) * at_lo / (at_lo - at_hi) - 1e-9)  # a hair over a whole one is rounding
    return None


def _cover(cfg, sides, price, bends):
    """The volume where the dumplings pay the shop's lease and one front worker, there every hour it's open. None when the
    lease or the hours are blank."""
    if not cfg.get("orders_per_hour") or cfg.get("shop_lease_per_month") is None:
        return None
    v = cost._values(cfg, ["shop_lease_per_month", "open_days_per_year", "wage_hr"])
    lease = v["shop_lease_per_month"] * 12 / v["open_days_per_year"]
    worker = v["wage_hr"] * len(cfg["orders_per_hour"])  # one number for each hour open
    # the first way to get there is the best plan there: none of the others earns that much yet
    found = [_covers(side, price, lease + worker, bends.get(m, [])) for m, side in sides.items()]
    return {"qty": min((q for q in found if q), default=None), "lease_per_day": lease, "worker_per_day": worker}


def _machine_flips(cfg, q, gap):
    """The operator's paid hours a day and the machine's dumplings an hour that use up its lead of gap USD a dumpling."""
    v = cost._values(cfg, cost.LABOR_KEYS["machine"])
    if not v["wage_hr"]:  # unpaid, so no hours use it up
        return None, None
    made = q * cost.per_good(v, "machine")
    hours = cost.machine_hours(v, made) + gap * q / v["wage_hr"]
    return hours, made / (hours - cost.prep_hours(v, made) - v["machine_setup_clean_hours_per_day"])  # speed only changes the folding


def _setup(cfg, costs, best, q, per_month):
    """What it costs to open the shop and how soon the profit left after rent and a front worker pays that back, and the
    machine's price on its own against the cheapest way without it. None when a setup cost is blank."""
    if cost.missing(cfg, {}, [*cost.SETUP_KEYS, *cost.LEAN.values(), "steamer_price"]):
        return None
    machine = cost._values(cfg, ["machine_price"])["machine_price"]
    bought = {"machine_price": machine} if best in ("machine", "mixed") else {}
    steam = cost._values(cfg, ["steamers", "steamer_price"])
    if steam["steamers"] > 1:  # the first one is in the kitchen equipment
        bought["steamer_price"] = (steam["steamers"] - 1) * steam["steamer_price"]

    def opening(items):
        total = sum(items.values())
        return {"items": items, "total": total,
                "payback_months": total / per_month if per_month > 1e-9 else None}  # as in _covers: a hair over 0 is rounding
    lean = cost._values(cfg, list(cost.LEAN.values()))
    vs = min((m for m in ("buy", "hand") if costs[m] is not None), key=costs.get)
    # the machine's cost has a day's share of its price in it already, so it really pays back a little sooner than this
    saves = (costs[vs] - costs["machine"]) * q
    return {**opening({**cost._values(cfg, cost.SETUP_KEYS), **bought}),
            "lean": opening({**{k: lean[x] for k, x in cost.LEAN.items()}, **bought}),
            "machine": {"vs": vs, "saves_per_day": saves, "payback_days": machine / saves if saves > 0 else None}}


def optimize(cfg, prices, qty_per_day, menu_price, shocks):
    """Numbers in, numbers out: a filled config and prices, so nothing here reads the db. Shocks are in %."""
    q = _number("qty_per_day", qty_per_day, lambda x: x > 0, f"above 0, up to {cost.MAX:,.0f}")
    price = _number("menu_price", menu_price, lambda x: x > 0, f"above 0, up to {cost.MAX:,.0f}")
    shocks = _shocks(shocks)
    days = cost._values(cfg, ["open_days_per_year"])["open_days_per_year"]

    def best_of(cfg, shocks):
        return _ranked({m: f(q) for m, f in _long_run(cfg, prices, shocks).items()})[0]

    def best_at(pct):  # every price moved together
        return best_of(cfg, dict.fromkeys(SHOCKS, pct))

    def parts_at(shocks):
        return {m: f(q) for m, f in _long_run(cfg, prices, shocks, scenario.long_run_parts).items()}
    sides = _long_run(cfg, prices, shocks)
    costs = {m: f(q) for m, f in sides.items()}
    best, runner_up = _ranked(costs)[:2]
    best_today = best_at(0)
    bends = {w: cost.labor_bends({**cfg, "labor_mode": w}) for w in _ways(cfg)}
    c, gap, keep = costs[best], costs[runner_up] - costs[best], price - costs[best]
    cover = _cover(cfg, sides, price, bends)
    left = keep * q - cover["lease_per_day"] - cover["worker_per_day"] if cover else 0  # a day. not known without the lease and hours
    # a dearer operator or a slower machine makes mixing dearer too, so the lead over it isn't what they'd use up
    hours, speed = _machine_flips(cfg, q, gap) if best == "machine" and runner_up != "mixed" else (None, None)
    shift = cost._values(cfg, ["min_shift_hours"])["min_shift_hours"]

    def best_paid(hours):  # the machine's operator, at least this long a day. the plan itself is one of them mostly
        return best if hours == cfg.get("operator_min_shift_hours") else best_of({**cfg, "operator_min_shift_hours": hours}, shocks)
    return {
        "qty_per_day": q, "menu_price": price, "shocks": shocks,
        "costs": costs,
        "staff": {**cost.staff(cost._values(cfg, cost.LABOR_KEYS["hand"]), q), "cost": costs["hand"]},
        "breakdown": parts_at(shocks),
        "breakdown_today": parts_at({}),
        "best": best,
        "best_today": best_today,  # with no shock
        "runner_up": runner_up,
        "gap": {"usd": gap, "share": gap / costs[runner_up] if costs[runner_up] else 0},  # share of the runner-up's cost
        "margin": keep / price,
        "keep_per_dumpling": keep,
        "profit_per_day": keep * q,
        "profit_per_year": keep * q * days,
        "setup": _setup(cfg, costs, best, q, left * days / 12),
        "cover": cover,
        "break_even_qty": {w: scenario.break_even(sides[w], sides["buy"], bends[w]) for w in cost.LABOR_MODES},
        # where the best plan changes, the rest staying as it is; None = it doesn't
        "flips": {"operator_hours": hours, "machine_rate_per_hr": speed, "under_qty": _under(sides, best, q, sum(bends.values(), []))},
        # the best plan with the machine's operator paid by the minute, and paid a folder's shortest shift
        "operator": {"by_minute": best_paid(0), "on_shift": best_paid(shift), "shift_hours": shift},
        # the smallest rise in every price together that changes today's best plan, else the smallest drop, else None
        "headroom_pct": next((x for x in SWEEP if best_at(x) != best_today), None),
        "full_hit_week": scenario.full_hit_week(cfg, _fractions(shocks), q),
    }


def run(qty_per_day=None, menu_price=None, shocks=None, config=None, prices=None):
    """The route: anything left out is the shop's own value."""
    cfg = cost._filled(config)

    def given(x, key):
        if x is None:
            cost._require_all(cfg, [key])
        return cfg[key] if x is None else x
    return optimize(cfg, prices or cost.load_prices(), given(qty_per_day, "qty_per_day"),
                    given(menu_price, "menu_price_per_dumpling"), shocks)


def run_many(plans=None):
    """The route for several at once, in order. One that can't be worked out refuses them all: the page shows them together."""
    prices = cost.load_prices()  # once: reading them is about a third of the work of a plan
    return {"results": [run(**(p or {}), prices=prices) for p in plans or []]}
