"""Service days at the dumpling shop, one or many. Discrete-event, seeded. Work passes through the stations in the order the
shop's feeds links put them: fold (one dumpling at a time, or one a folder), steam (in batches), serve (a whole order).

Engine reused from commit e2c84e8. Mechanics follow Brian Potter, The Origins of
Efficiency; chapters cited inline. Every number about the shop comes from config or data/assumptions.json;
only how many days to run is set here.
"""
import heapq
import math
import random
import statistics
from collections import deque

import cost
import ontology
import scenario
from errors import ApiError

STATIONS = ("fold", "steam", "serve")  # the ones it knows how to run, not their order
MODES = ("hand", "machine")
EPS = 1e-9
DAYS = 30
# dumplings ordered in a day; the page's demand slider stops here too (LIMIT in Kitchen.tsx). Simulating this many took up to 0.6 s
# on a laptop (2,000: 0.3 s), and the one small server is slower and shared: more would only keep it busy
MOST = 5_000
PRACTICE = ("experienced", "new")
LEARNED_KEYS = [*cost.LEARNING_KEYS, "qty_per_day", "open_days_per_week"]  # what an experienced folder's rate takes
# rate, spread and what else it takes, for a mode or, by hand and to order, the folder's practice
FOLD_KEYS = {"hand": ["fold_rate_per_hr", "fold_cv_hand", "folders"], "machine": ["machine_rate_per_hr", "fold_cv_machine"],
             "experienced": ["fold_rate_per_hr", "fold_cv_hand", "folders", *LEARNED_KEYS],
             "new": ["fold_rate_per_hr", "fold_cv_new", "folders"]}
COMMON_KEYS = ["orders_per_hour", "dumplings_per_order", "steamer_capacity", "steam_minutes",
               "steam_max_wait_minutes", "steamers", "serve_minutes_per_order", "serve_cv"]


class SimulatorError(ApiError):
    pass


def required_keys(way):
    return FOLD_KEYS[way] + COMMON_KEYS


def _num(x):
    return isinstance(x, (int, float)) and not isinstance(x, bool)


def _values(cfg, way):
    """Each key from config, else assumptions.json; every missing one is named in one error. way: one of FOLD_KEYS."""
    keys = required_keys(way)
    rate, cv = keys[:2]
    # one read of the shop
    assumptions, line = ontology._read(lambda db: (ontology.assumptions(db), ontology.station_order(db)))
    if sorted(line) != sorted(STATIONS):
        raise SimulatorError(f"the simulator needs the stations {', '.join(STATIONS)}, the shop has {', '.join(line)}")
    gaps = cost.missing(cfg, assumptions, keys)
    if gaps:
        raise SimulatorError(f"missing assumptions: {', '.join(gaps)} (not in config, and assumptions.json value is null)")
    v = {"folders": 1, **{k: cfg[k] if cfg.get(k) is not None else assumptions[k]["value"] for k in keys}}  # one machine
    v["order"] = line
    hours = v["orders_per_hour"]
    if not isinstance(hours, list) or not hours or not all(_num(h) and 0 <= h <= cost.MAX for h in hours):
        raise SimulatorError(f"orders_per_hour must be a non-empty list of numbers >= 0, up to {cost.MAX:,.0f}, got {hours!r}")
    for k in ("dumplings_per_order", "steamer_capacity", "folders"):
        if not _num(v[k]) or not 1 <= v[k] <= cost.MAX or v[k] != int(v[k]):
            raise SimulatorError(f"{k} must be a whole number >= 1, up to {cost.MAX:,.0f}, got {v[k]!r}")
        v[k] = int(v[k])
    cost._values(v, ["steamers"])  # checks it
    # however few orders are expected, one can come in. a hair over is rounding: the page's hours are shares of a day
    if max(1, sum(hours)) * v["dumplings_per_order"] > MOST * (1 + 1e-12):
        raise SimulatorError(f"the kitchen simulator stops at {MOST:,} dumplings a day: lower the dumplings a day")
    for k in (rate, "steam_minutes", "serve_minutes_per_order"):
        if not _num(v[k]) or not 0 < v[k] <= cost.MAX:
            raise SimulatorError(f"{k} must be a number > 0, up to {cost.MAX:,.0f}, got {v[k]!r}")
    for k in (cv, "serve_cv", "steam_max_wait_minutes"):
        if not _num(v[k]) or not 0 <= v[k] <= cost.MAX:
            raise SimulatorError(f"{k} must be a number >= 0, up to {cost.MAX:,.0f}, got {v[k]!r}")
    v["fold_rate"], v["fold_cv"] = v[rate], v[cv]
    if way == "experienced":
        # potter, origins of efficiency, ch. 6, 7 (learning curve): practice makes the work faster and steadier
        cost._values(v, LEARNED_KEYS)  # checks them
        v["fold_rate"] = cost.fold_rate_in_week(v, v["qty_per_day"], scenario.WEEKS)
    return v


def _settings(config=None, mode="hand", seed=0, fold_ahead=True, practice="experienced"):
    """The values a day runs on, and what an answer says about how it was run."""
    cfg = config or {}
    mode = mode or "hand"
    fold_ahead = True if fold_ahead is None else fold_ahead
    practice = practice or "experienced"
    seed = 0 if seed is None else seed
    if mode not in MODES:
        raise SimulatorError(f"mode must be hand or machine, got {mode!r}")
    if not isinstance(seed, int) or isinstance(seed, bool):
        raise SimulatorError(f"seed must be a whole number, got {seed!r}")
    if not isinstance(fold_ahead, bool):
        raise SimulatorError(f"fold_ahead must be true or false, got {fold_ahead!r}")
    if practice not in PRACTICE:
        raise SimulatorError(f"practice must be experienced or new, got {practice!r}")
    practice = practice if mode == "hand" and not fold_ahead else None
    v = _values(cfg, practice or mode)
    # potter, origins of efficiency, ch. 1 (buffers): folded before opening, the day's dumplings are a stock between the
    # stations, so folding holds nothing up: an ordered dumpling goes from the stock straight to the station after fold.
    # shortcut: the stock is exactly what that day's orders take, so it never runs out and none is left over; start the
    # day with a guess at the orders if running out should be possible
    v["line"] = [s for s in v["order"] if not (fold_ahead and s == "fold")]
    return v, {
        "mode": mode,
        "seed": seed,
        "practice": practice,
        "fold_rate_per_hr": v["fold_rate"],
        "fold_cv": v["fold_cv"],
        "service_minutes": len(v["orders_per_hour"]) * 60,
        "fold_ahead": fold_ahead,
        "order": v["order"],
    }


def run(*args, **settings):
    """One day. Takes what _settings does."""
    v, about = _settings(*args, **settings)
    day = _day(v, about["seed"])
    return {**about, **day, "bottleneck": max(v["line"], key=lambda s: day["stations"][s]["utilization"])}


def run_days(*args, **settings):
    """DAYS seeded days in a row, seed the first one's: each number as its average and range over them. Takes what
    _settings does."""
    v, about = _settings(*args, **settings)
    # potter, origins of efficiency, ch. 6 (variability): one day can be lucky, so it takes many to see what's usual
    over = _ranges([_day(v, about["seed"] + i) for i in range(DAYS)])
    # potter, origins of efficiency, ch. 6 (bottleneck): the station using the largest share of its capacity
    return {**about, "days": DAYS, **over,
            "bottleneck": max(v["line"], key=lambda s: over["stations"][s]["utilization"]["avg"])}


def _ranges(xs):
    """The same answer from every day, with each number as its average, lowest and highest."""
    if isinstance(xs[0], dict):
        return {k: _ranges([x[k] for x in xs]) for k in xs[0]}
    if not _num(xs[0]):
        return xs[0]  # the same every day
    return {"avg": statistics.mean(xs), "min": min(xs), "max": max(xs)}  # an exact mean: rounding can't put it outside


def _day(v, seed):
    line = v["line"]
    per_order, capacity = v["dumplings_per_order"], v["steamer_capacity"]
    close = len(v["orders_per_hour"]) * 60  # minutes; the day stops here, unserved orders stay unserved
    rng = random.Random(seed)

    # potter, origins of efficiency, ch. 2 (new process): hand vs machine folding, each with its own numbers
    times = {"fold": (60 / v["fold_rate"], v["fold_cv"]),
             "serve": (v["serve_minutes_per_order"], v["serve_cv"])}

    def draw(station):
        # potter, origins of efficiency, ch. 6 (variability): random step time from mean + spread.
        # lognormal matched to mean and cv (std / mean) so a time is never negative; cv 0 = fixed time
        mean, cv = times[station]
        if cv == 0:
            return mean
        s2 = math.log(1 + cv ** 2)
        return rng.lognormvariate(math.log(mean) - s2 / 2, math.sqrt(s2))

    t = 0.0
    events, seq = [], 0
    queue = {s: deque() for s in STATIONS}  # (order, time it joined): one per dumpling at fold/steam, per order at serve
    # potter, origins of efficiency, ch. 6 (bottleneck): one more steamer is one more batch at once, so the slowest step can move
    at_once = {"fold": v["folders"], "steam": v["steamers"], "serve": 1}  # one a folder, one load a steamer, one order
    full = {"fold": 1, "steam": capacity, "serve": per_order}  # dumplings in each of those
    busy = {s: 0 for s in STATIONS}  # how many of those it's on now
    inside = {s: 0 for s in STATIONS}  # dumplings in them: counted whole, so uneven loads leave no rounding behind
    busy_area = {s: 0.0 for s in STATIONS}
    used_area = {s: 0.0 for s in STATIONS}
    max_queue = {s: 0 for s in STATIONS}
    waits = {s: [] for s in STATIONS}
    processed = {s: 0 for s in STATIONS}
    short = {}  # (order, serve or None for out of the shop) -> dumplings of it still to come
    orders = served = 0
    pending_check = None

    def schedule(at, kind, payload=None):
        nonlocal seq
        heapq.heappush(events, (at, seq, kind, payload))
        seq += 1

    for h, n in enumerate(v["orders_per_hour"]):
        at = h * 60.0
        while n > 0:  # orders arrive at random within the hour, n expected
            at += rng.expovariate(n / 60)
            if at >= (h + 1) * 60:
                break
            schedule(at, "order")

    def arrive(dumplings, at):
        """Dumplings, each given as the order it's in, reach the at-th station of the line. Past the last they're out."""
        nonlocal served
        station = line[at] if at < len(line) else None
        if station in ("fold", "steam"):
            queue[station].extend((order, t) for order in dumplings)
        else:  # serving and leaving are by the order: once all its dumplings are here
            for order in dumplings:
                short[order, station] = short.get((order, station), per_order) - 1
                if short[order, station] == 0:
                    if station:
                        queue[station].append((order, t))
                    else:
                        served += 1
        if station:
            try_start(station)

    def try_start(station):
        # potter, origins of efficiency, ch. 6 (queues): work waits in front of a busy station
        while queue[station] and busy[station] < at_once[station]:
            if station == "steam":
                if not try_steam():
                    return
                continue  # another free steamer may have a load waiting too
            order, since = queue[station].popleft()
            waits[station].append(t - since)
            busy[station] += 1
            inside[station] += full[station]
            schedule(t + draw(station), "done", (station, [order] * full[station]))

    def try_steam():
        """Load a free steamer. False if it waits for more."""
        # potter, origins of efficiency, ch. 4, 9 (batching): a steamer starts when it has a full batch
        # or the oldest waiting dumpling has waited steam_max_wait_minutes, then steams the whole load
        nonlocal pending_check
        q = queue["steam"]
        deadline = q[0][1] + v["steam_max_wait_minutes"]
        if len(q) >= capacity or t >= deadline - EPS:
            load = [q.popleft() for _ in range(min(capacity, len(q)))]
            waits["steam"].extend(t - since for _, since in load)
            busy["steam"] += 1
            inside["steam"] += len(load)
            processed["steam"] += len(load)
            schedule(t + v["steam_minutes"], "done", ("steam", [order for order, _ in load]))
            return True
        if pending_check != deadline:
            pending_check = deadline
            schedule(deadline, "steam_check")
        return False

    while events and events[0][0] <= close:
        at, _, kind, payload = heapq.heappop(events)
        for s in STATIONS:
            busy_area[s] += busy[s] * (at - t)
            used_area[s] += inside[s] / full[s] * (at - t)
        t = at
        if kind == "order":
            arrive([orders] * per_order, 0)
            orders += 1
        elif kind == "steam_check":
            try_start("steam")
        else:
            station, dumplings = payload
            busy[station] -= 1
            inside[station] -= len(dumplings)
            if station != "steam":  # a load counts when it goes in
                processed[station] += 1
            arrive(dumplings, line.index(station) + 1)
            try_start(station)
        for s in STATIONS:
            max_queue[s] = max(max_queue[s], len(queue[s]))
    for s in STATIONS:
        busy_area[s] += busy[s] * (close - t)
        used_area[s] += inside[s] / full[s] * (close - t)

    stations = {s: {"utilization": used_area[s] / close / at_once[s],  # capacity used; only the steamer's isn't equal to busy
                    "busy": busy_area[s] / close / at_once[s],
                    "max_queue": max_queue[s],
                    "queue_unit": "orders" if s == "serve" else "dumplings",
                    "avg_wait_minutes": sum(waits[s]) / len(waits[s]) if waits[s] else 0.0,
                    "processed": processed[s]} for s in line}
    ordered = orders * per_order
    return {
        # folding only, at the cost model's rate, all folders together: no prep or setup in the hours
        "folded_stock": None if "fold" in line else {"at_open": ordered, "hours": ordered / (v["fold_rate"] * v["folders"])},
        "stations": {"fold": None, **stations},
        "orders_ordered": orders,
        "orders_served": served,
        "orders_unserved": orders - served,
    }
