"""Make vs buy cost per dumpling, and a volume sweep for break-even. Volume (qty) is dumplings per day.

Every number comes from config, the shop's objects (seeded from data/assumptions.json, ASSUMPTIONS_PATH) or the
fred prices in price_series, never from here.
"""
import math
import re
from pathlib import Path

import db as dbmod
import ontology
from errors import ApiError

ASSUMPTIONS_PATH = Path(__file__).resolve().parent.parent / "data" / "assumptions.json"


class CostError(ApiError):
    pass


GRAMS_PER_LB = 453.59237  # exact by definition, a unit conversion, not a model value
MAX = 1e9  # no real input is near this; checking x <= MAX also keeps nan, infinity and overflowing numbers out
MOST = {"open_days_per_year": 366}
MOST_STEAMERS = 3
MOST_SCRAP = 0.5
PORK, FLOUR, CABBAGE, GAS = "APU0000FD4101", "APU0000701111", "WPU01130211", "APUS49A74714"
BASKET = (PORK, FLOUR, CABBAGE)
LABOR_MODES = ("hand", "machine")  # all of it one way; "mixed" splits it by hand_share

RECIPE_KEYS = ["pork_g", "cabbage_g", "wrapper_g", "other_filling_g", "cabbage_usd_per_lb", "other_filling_usd_per_lb"]
DELIVERY_KEYS = ["delivery_miles", "truck_mpg", "open_days_per_week"]
STEAM_KEYS = ["steamers", "steamer_energy_per_day"]
PREP_KEYS = ["prep_cleanup_minutes_per_day", "dough_mix_minutes", "filling_mix_minutes", "mix_batch_dumplings"]
SCRAP = {"hand": "hand_scrap_pct", "machine": "machine_scrap_pct"}  # the share that comes out bad
LABOR_KEYS = {"hand": ["fold_rate_per_hr", "wage_hr", "min_shift_hours", "max_shift_hours", *PREP_KEYS, "folders", SCRAP["hand"]],
              "machine": ["machine_price", "machine_rate_per_hr", "machine_life_years", "open_days_per_year", "wage_hr",
                          "machine_setup_clean_hours_per_day", *PREP_KEYS, "machine_maintenance_pct_per_year",
                          "operator_min_shift_hours", SCRAP["machine"]]}
LABOR_KEYS["mixed"] = list(dict.fromkeys([*LABOR_KEYS["hand"], *LABOR_KEYS["machine"], "hand_share"]))
BUY_KEYS = RECIPE_KEYS + DELIVERY_KEYS + STEAM_KEYS + ["buy_case_price", "buy_case_count", "buy_dumpling_g", "dough_water_share",
                                                       "buy_case_price_date",
                                                       "buy_deliveries_per_week", "passthrough_pct", "passthrough_lag_months"]
SETUP_KEYS = ["setup_lease_deposit", "setup_buildout", "setup_equipment", "setup_permits", "setup_opening_inventory"]  # paid once, in no cost here
LEAN = {k: f"{k}_lean" for k in SETUP_KEYS}  # the least a shop like this opens with
POSITIVE = {"fold_rate_per_hr", "folders", "max_shift_hours", "machine_rate_per_hr", "machine_life_years", "open_days_per_year",
            "open_days_per_week", "buy_case_count", "buy_dumpling_g", "truck_mpg", "mix_batch_dumplings"}  # divisors


def make_keys(mode="hand"):
    return (RECIPE_KEYS + DELIVERY_KEYS + STEAM_KEYS + ["waste_pct", "rent_energy_per_day", "make_deliveries_per_week"]
            + LABOR_KEYS[mode])


def _assumptions():
    """{key: {value, unit, source, kind}} from the objects; assumptions.json only seeds them (ontology.seed)."""
    conn = dbmod.get_db()
    try:
        return ontology.assumptions(conn)
    finally:
        conn.close()


def _filled(config):
    """config with its gaps filled from one read of the objects, so a decision saved midway can't mix into a result."""
    return {**{k: a["value"] for k, a in _assumptions().items()},
            **{k: v for k, v in (config or {}).items() if v is not None}}


def missing(cfg, assumptions, keys):
    return [k for k in keys if cfg.get(k) is None and assumptions.get(k, {}).get("value") is None]


def _mode(cfg):
    """hand, machine or mixed. Mixed with nothing folded by hand is the machine, and with all of it by hand is hand."""
    mode = cfg.get("labor_mode", "hand")
    if mode not in LABOR_KEYS:
        raise CostError(f"labor_mode must be one of {tuple(LABOR_KEYS)}, got {mode!r}")
    if mode == "mixed":
        return {0: "machine", 1: "hand"}.get(_values(cfg, ["hand_share"])["hand_share"], mode)
    return mode


def _require_all(cfg, keys):
    gaps = missing(cfg, {}, keys) and missing(cfg, _assumptions(), keys)
    if gaps:
        raise CostError(f"missing assumptions: {', '.join(gaps)} (not in config, and assumptions.json value is null)")


def _values(cfg, keys):
    """Each key from config, else assumptions.json; every missing one is named in one error."""
    _require_all(cfg, keys)
    assumptions = _assumptions() if missing(cfg, {}, keys) else {}  # a sweep fills cfg first, so it reads the db once
    out = {}
    for k in keys:
        v = cfg[k] if cfg.get(k) is not None else assumptions[k]["value"]
        if k == "buy_case_price_date":
            # not before 2000: the passthrough walks every month since, and notes each one without prices
            if not isinstance(v, str) or not re.fullmatch(r"20[0-9]{2}-(0[1-9]|1[0-2])", v):
                raise CostError(f"buy_case_price_date must be a month like 2026-01, from 2000 on, got {v!r}")
        elif k == "passthrough_lag_months":
            if isinstance(v, bool) or not isinstance(v, int) or v < 0:
                raise CostError(f"passthrough_lag_months must be a whole number >= 0, got {v!r}")
        elif k == "folders" and (isinstance(v, bool) or not isinstance(v, (int, float)) or not 1 <= v <= 10_000 or v != int(v)):
            raise CostError("staff must be a whole number from 1 to 10,000")
        elif k == "steamers" and (isinstance(v, bool) or v not in range(1, MOST_STEAMERS + 1)):
            raise CostError(f"steamers must be a whole number from 1 to {MOST_STEAMERS}")
        elif k == "hand_share":
            if isinstance(v, bool) or not isinstance(v, (int, float)) or not 0 <= v <= 1:
                raise CostError(f"hand_share must be a number from 0 to 1 (0.3 = 30% by hand), got {v!r}")
        elif k in SCRAP.values():
            if isinstance(v, bool) or not isinstance(v, (int, float)):
                raise CostError(f"{k} must be a number from 0 to {MOST_SCRAP} (0.1 = 10% bad), got {v!r}")
            v = min(MOST_SCRAP, max(0, v))
        elif isinstance(v, bool) or not isinstance(v, (int, float)) or not 0 <= v <= MOST.get(k, MAX) or (k in POSITIVE and v == 0):
            raise CostError(f"{k} must be a number {'above 0, up to' if k in POSITIVE else 'from 0 to'} {MOST.get(k, MAX):,.0f}")
        out[k] = v
    return out


def load_prices():
    """{series: {date: value}} for the series the cost model reads, from price_series (never from fred)."""
    conn = dbmod.get_db()
    try:
        rows = conn.execute("SELECT series, date, value FROM price_series WHERE series IN (?, ?, ?, ?)",
                            (*BASKET, GAS)).fetchall()
    finally:
        conn.close()
    prices = {s: {} for s in (*BASKET, GAS)}
    for r in rows:
        prices[r["series"]][r["date"]] = r["value"]
    empty = [s for s, p in prices.items() if not p]
    if empty:
        raise CostError(f"no prices for {', '.join(empty)} in price_series: run backend/import_prices.py and restart the app")
    return prices


def _latest(prices, series):
    date = max(prices[series])
    return date, prices[series][date]


def _shift(month, n):
    y, m = map(int, month.split("-"))
    i = y * 12 + m - 1 + n
    return f"{i // 12:04d}-{i % 12 + 1:02d}"


def _ingredients(v, pork, flour, cabbage_ratio):
    """USD per dumpling of filling + wrapper. cabbage_usd_per_lb is the latest price; the index only scales it."""
    return (v["pork_g"] * pork + v["wrapper_g"] * flour
            + v["cabbage_g"] * v["cabbage_usd_per_lb"] * cabbage_ratio
            + v["other_filling_g"] * v["other_filling_usd_per_lb"]) / GRAMS_PER_LB


LEARNING_KEYS = ["learning_rate", "first_batch"]


def learned_fold_rate(base_rate, cumulative, first_batch, learning_rate):
    """Hand fold rate after `cumulative` dumplings folded, from base_rate measured at first_batch.

    learning_rate is the share of fold time saved per doubling of cumulative volume: 0.2 = 20% less time per
    dumpling each doubling (an "80% curve"). time = base time * (cumulative / first_batch) ^ log2(1 - learning_rate).
    """
    # potter, origins of efficiency, ch. 7 (learning curve): each doubling of cumulative output cuts unit time
    if isinstance(learning_rate, bool) or not isinstance(learning_rate, (int, float)) or not 0 <= learning_rate < 1:
        raise CostError(f"learning_rate must be in [0, 1): 0.2 = 20% less time per doubling, got {learning_rate!r}")
    if isinstance(first_batch, bool) or not isinstance(first_batch, (int, float)) or first_batch <= 0:
        raise CostError(f"first_batch must be a number > 0, got {first_batch!r}")
    try:
        rate = base_rate * (cumulative / first_batch) ** -math.log2(1 - learning_rate)
    except OverflowError:
        rate = math.inf
    if rate > MAX:
        raise CostError(f"learning_rate {learning_rate} from a first_batch of {first_batch} makes folding too fast to be real")
    return rate


def fold_rate_in_week(v, qty, week):
    """Hand fold rate at the start of a week folding qty a day. Week 1 starts the count at first_batch."""
    folded = v["first_batch"] + qty * v["open_days_per_week"] * (week - 1)
    return learned_fold_rate(v["fold_rate_per_hr"], folded, v["first_batch"], v["learning_rate"])


def prep_hours(v, qty):
    """Hours of prep a day: mixing dough and filling for this many dumplings, and a cleanup that takes as long whatever you
    make. A part batch counts for its share: no jump at each batch, so a day's cost stays a straight line between its bends."""
    mixing = qty * (v["dough_mix_minutes"] + v["filling_mix_minutes"]) / v["mix_batch_dumplings"]
    return (v["prep_cleanup_minutes_per_day"] + mixing) / 60


def _with_mixing(v, rate):
    """Dumplings an hour when mixing their dough and filling counts too, on top of folding them at this rate."""
    return rate / (1 + prep_hours({**v, "prep_cleanup_minutes_per_day": 0}, rate))


def _folders(v, hours):
    """People it takes to do this many hours of work in a day, at least the shop's own folders."""
    # a hair over a full day is rounding, not work for one more
    return max(v["folders"], math.ceil(min(hours / v["max_shift_hours"], MAX) * (1 - 1e-12)))


def staff(v, qty):
    """The shop's own folders: the whole dumplings a day they can prep for and fold working max_shift_hours each, and how
    many people this volume takes."""
    most = (v["folders"] * v["max_shift_hours"] - prep_hours(v, 0)) * _with_mixing(v, v["fold_rate_per_hr"])
    return {"folders": v["folders"], "most_per_day": max(0, math.floor(most * (1 + 1e-12))),  # as in _folders: a hair is rounding
            "needed": _folders(v, prep_hours(v, qty) + qty / v["fold_rate_per_hr"])}


def hand_hours(v, qty, rate=None):
    """Hours of prep and hand folding paid a day, all folders together. Both are done ahead in one block, and each folder
    is paid a shift: at least min_shift_hours, however little there is to do. Nobody works past max_shift_hours."""
    hours = prep_hours(v, qty) + qty / (rate or v["fold_rate_per_hr"])
    return max(_folders(v, hours) * v["min_shift_hours"], hours)


def _hand_bends(v):
    """Hours of work by hand where the hours paid bend: every folder's shift is full, or it takes one more folder. That can
    add pay all at once, so it's two, a hair apart: the straight line between them is the jump."""
    shift, day = v["min_shift_hours"], v["max_shift_hours"]
    first, bends = math.floor(_folders(v, prep_hours(v, 0))), []
    # shortcut: after 50 more folders the steps are taken for one straight line; look further if a shop ever gets there
    for n in range(first, first + 50):
        full, most = max(n, v["folders"]) * shift, n * day
        if full < most:
            bends.append(full)
        if (n + 1) * shift <= most:  # one more fills their shift at once, and so does everyone after
            break
        bends += [most, most * (1 + 1e-9)]
    return bends


def machine_hours(v, qty):
    """Hours of the machine's operator paid a day: prep, setup and cleaning, then as long as it takes to fold, or
    operator_min_shift_hours if that's longer."""
    return max(v["operator_min_shift_hours"],
               prep_hours(v, qty) + v["machine_setup_clean_hours_per_day"] + qty / v["machine_rate_per_hr"])


def _split(v, qty):
    """What the folders do and what the machine does when both fold: (values, dumplings a day) for each. All the prep is the
    folders': only their share of each batch they mix is left for them to fold."""
    return (({**v, "mix_batch_dumplings": v["mix_batch_dumplings"] * v["hand_share"]}, qty * v["hand_share"]),
            ({**v, **dict.fromkeys(PREP_KEYS[:3], 0)}, qty * (1 - v["hand_share"])))


def mixed_hours(v, qty):
    """Hours paid a day when folders and the machine's operator both work, each paid their own shift."""
    by_hand, by_machine = _split(v, qty)
    return hand_hours(*by_hand) + machine_hours(*by_machine)


def labor_bends(cfg):
    """Volumes where the labor cost bends, lowest first; between them a whole day of it is a straight line. It bends where
    the minimum shift is full, unless the work before folding already takes that long, and by hand at each folder more."""
    mode = _mode(cfg)
    v = _values(cfg, LABOR_KEYS[mode])
    if mode == "mixed":  # where either one's does, at the whole volume that gives it that much. none past MAX: no day is that big
        return sorted({x / part for way, (of, part) in zip(LABOR_MODES, _split(v, 1))
                       for x in labor_bends({**of, "labor_mode": way}) if x / part <= MAX / 2})
    if mode == "machine":
        hours, rate = [v["operator_min_shift_hours"] - v["machine_setup_clean_hours_per_day"]], v["machine_rate_per_hr"]
    else:
        hours, rate = _hand_bends(v), v["fold_rate_per_hr"]
    return sorted({qty for h in hours if (qty := (h - prep_hours(v, 0)) * _with_mixing(v, rate)) > 0})


def per_good(v, mode):
    """What a dumpling made this way costs is multiplied by this for one you can sell: the bad ones are paid for too."""
    # shortcut: this raises the day's fixed costs too, and by hand they'd hardly rise while the shift isn't full; price q / (1 - bad) made a day instead
    if mode == "mixed":
        bad = v["hand_share"] * v[SCRAP["hand"]] + (1 - v["hand_share"]) * v[SCRAP["machine"]]
    else:
        bad = v[SCRAP[mode]]
    return 1 / (1 - bad)


def _machine_fixed(v):
    """USD a day the machine costs before it folds anything: its price over its life, plus upkeep."""
    return (v["machine_price"] / (v["machine_life_years"] * v["open_days_per_year"])
            + v["machine_price"] * v["machine_maintenance_pct_per_year"] / v["open_days_per_year"])


def _delivery(v, gas, per_week, qty):
    return gas * v["delivery_miles"] / v["truck_mpg"] * per_week / (qty * v["open_days_per_week"])


def _more_steamers(v):
    """USD a day to run every steamer after the first. Frozen dumplings are steamed too, so buying pays it as well."""
    return (v["steamers"] - 1) * v["steamer_energy_per_day"]


def _qty(q):
    if isinstance(q, bool) or not isinstance(q, (int, float)) or not 0 < q <= MAX:
        raise CostError(f"qty_per_day must be a number above 0, up to {MAX:,.0f}")
    return q


def make_cost(config, qty, prices=None):
    cfg = config or {}
    q = _qty(qty)
    mode = _mode(cfg)
    v = _values(cfg, make_keys(mode))
    prices = prices or load_prices()
    (pork_date, pork), (flour_date, flour), (gas_date, gas) = (_latest(prices, s) for s in (PORK, FLOUR, GAS))
    ingredients = _ingredients(v, pork, flour, 1)
    hours = {"hand": hand_hours, "machine": machine_hours, "mixed": mixed_hours}[mode](v, q)
    labor = (v["wage_hr"] * hours + (0 if mode == "hand" else _machine_fixed(v))) / q
    breakdown = {
        "ingredients": ingredients,
        "labor": labor,
        "rent_energy": (v["rent_energy_per_day"] + _more_steamers(v)) / q,
        "waste": ingredients * v["waste_pct"],
        "delivery": _delivery(v, gas, v["make_deliveries_per_week"], q),
    }
    good = per_good(v, mode)
    breakdown = {k: x * good for k, x in breakdown.items()}
    return {"qty": q, "labor_mode": mode, "per_dumpling": sum(breakdown.values()), "breakdown": breakdown,
            "labor_hours_per_day": hours, "prices_as_of": {"pork": pork_date, "flour": flour_date, "gas": gas_date}}


def machine_payback(config, prices=None):
    """Dumplings a day where folding by machine starts to cost less than by hand. qty is 0 when it does from the first
    dumpling and None when it never does. Many bad ones by machine can make by hand cost less again, from until to again
    (None = for good); missing lists the null values it needs."""
    cfg = config or {}
    gaps = missing(cfg, _assumptions(), list(dict.fromkeys(make_keys("hand") + make_keys("machine"))))
    if gaps:
        return {"qty": None, "until": None, "again": None, "missing": gaps}
    prices = prices or load_prices()
    hand, machine = ({**cfg, "labor_mode": way} for way in LABOR_MODES)
    # a whole day's costs are straight lines between the bends, so where the two cross is exact. a hair over 0 is rounding
    points = [(q, q * (make_cost(machine, q, prices)["per_dumpling"] - make_cost(hand, q, prices)["per_dumpling"]) + 1e-9)
              for q in sorted({1e-6, *(x for x in (*labor_bends(hand), *labor_bends(machine)) if x < MAX), MAX})]
    # shortcut: who wins can turn more than three times with more folders; list every turn if that ever shows
    qty, until, again = [*([0] if points[0][1] < 0 else []), *crossings(points), None, None, None][:3]
    return {"qty": qty, "until": until, "again": again, "missing": []}


def passthrough_move(v, prices):
    """USD change in one dumpling's ingredients from the case price month to (latest month - lag). None if an end has no data.

    Months with no fred data (2025-10 is blank for pork and flour) are never filled in: an end landing on
    one leaves the move blank, and a gap inside the window gets a note.
    """
    latest = min(max(prices[s]) for s in BASKET)[:7]  # newest month every basket series has
    start, end = v["buy_case_price_date"], _shift(latest, -v["passthrough_lag_months"])
    if end <= start:
        return 0.0, start, end, [f"no ingredient move has passed through yet ({end} is not after {start})"]
    cab_latest = _latest(prices, CABBAGE)[1]

    def basket(month):
        p = {s: prices[s].get(month + "-01") for s in BASKET}
        gaps = [s for s, x in p.items() if x is None]
        return gaps, (None if gaps else _ingredients(v, p[PORK], p[FLOUR], p[CABBAGE] / cab_latest))

    notes = []
    month = _shift(start, 1)
    while month < end:
        gaps, _ = basket(month)
        if gaps:
            notes.append(f"{month}: no fred data for {', '.join(gaps)}, skipped (not filled)")
        month = _shift(month, 1)
    (g0, b0), (g1, b1) = basket(start), basket(end)
    for m, g in ((start, g0), (end, g1)):
        if g:
            notes.append(f"{m}: no fred data for {', '.join(g)}, passthrough left blank")
    if b0 is None or b1 is None:
        return None, start, end, notes
    return b1 - b0, start, end, notes


def finished_g(v):
    """Grams of one of our dumplings, with the water in its dough."""
    return v["pork_g"] + v["cabbage_g"] + v["wrapper_g"] * (1 + v["dough_water_share"]) + v["other_filling_g"]


def buy_cost(config, qty, prices=None):
    cfg = config or {}
    q = _qty(qty)
    v = _values(cfg, BUY_KEYS)
    prices = prices or load_prices()
    # bought dumplings are priced by weight, scaled to one of ours: a 2x heavier dumpling of ours needs 2 of theirs
    case = v["buy_case_price"] / v["buy_case_count"] * finished_g(v) / v["buy_dumpling_g"]
    move, start, end, notes = passthrough_move(v, prices)
    breakdown = {
        "case": case,
        "delivery": _delivery(v, _latest(prices, GAS)[1], v["buy_deliveries_per_week"], q),
        # a share of the ingredient dollars, not of the case price: labor, margin and the freezer don't follow pork
        "passthrough": None if move is None else v["passthrough_pct"] * move,
    }
    if more := _more_steamers(v):  # the one kitchen cost buying has
        breakdown["rent_energy"] = more / q
    return {"qty": q, "per_dumpling": None if move is None else sum(breakdown.values()), "breakdown": breakdown,
            "passthrough": {"from": start, "to": end, "ingredient_change_usd": move}, "notes": notes}


def crossings(points):
    """points: [(qty, make_per_dumpling - buy_per_dumpling)] sorted by qty -> break-even qtys, linearly interpolated."""
    out = []
    for (q0, d0), (q1, d1) in zip(points, points[1:]):
        if d0 == 0:
            out.append(q0)
        elif d0 * d1 < 0:
            out.append(q0 + (q1 - q0) * d0 / (d0 - d1))
    if points and points[-1][1] == 0:
        out.append(points[-1][0])
    return out


def sweep(config=None, quantities=()):
    """Make and buy cost per dumpling at each volume (dumplings per day), and where they cross."""
    if not quantities or not isinstance(quantities, (list, tuple)):
        raise CostError("quantities is required: pass the dumplings-per-day volumes to sweep")
    if not all(isinstance(q, int) and not isinstance(q, bool) and 1 <= q <= MAX for q in quantities):
        raise CostError(f"quantities must be whole numbers >= 1, up to {MAX:,.0f}")
    cfg = _filled(config)
    _require_all(cfg, list(dict.fromkeys(make_keys(_mode(cfg)) + BUY_KEYS)))  # one error naming both sides' gaps
    prices = load_prices()
    points, notes = [], []
    for q in sorted(set(quantities)):
        mp = make_cost(cfg, q, prices)["per_dumpling"]
        b = buy_cost(cfg, q, prices)
        notes = b["notes"]  # passthrough does not depend on volume
        bp = b["per_dumpling"]
        cheaper = None if bp is None else "make" if mp < bp else "buy" if bp < mp else "tie"
        points.append({"qty": q, "make_per_dumpling": mp, "buy_per_dumpling": bp, "cheaper": cheaper})
    diffs = [(p["qty"], p["make_per_dumpling"] - p["buy_per_dumpling"]) for p in points if p["buy_per_dumpling"] is not None]
    return {"points": points, "break_even_qty": crossings(diffs), "machine_payback": machine_payback(cfg, prices),
            "notes": notes}
