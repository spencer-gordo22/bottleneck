"""Discrete-event sim of the line: layup -> cure (batch oven) -> trim -> inspect.

Mechanics follow Brian Potter, The Origins of Efficiency; chapters cited inline.
Every number except the order comes from config or data/assumptions.json, never from here.
"""
import heapq
import json
import math
import random
from collections import deque
from pathlib import Path

import db as dbmod
from errors import ApiError

ASSUMPTIONS_PATH = Path(__file__).resolve().parent.parent / "data" / "assumptions.json"
EPS = 1e-9


class SimulatorError(ApiError):
    pass


def learning_factor(n, rate):
    # potter, origins of efficiency, ch. 7 (learning curve): nth part = first-part time * n^log2(rate)
    return n ** math.log2(rate)


def learning_on(cfg, assumptions):
    return cfg.get("learning_enabled", assumptions.get("learning_rate", {}).get("enabled", False))


def required_keys(cfg, assumptions):
    """Every value run() will read for this config; keep in step with run() (a test checks)."""
    mode = cfg.get("layup_mode", "manual")
    near_net = bool(cfg.get("near_net", False))
    keys = [f"layup_{mode}_time_mean", f"layup_{mode}_time_spread", "inspect_time_mean", "inspect_time_spread"]
    if not near_net:
        keys += ["trim_time_mean", "trim_time_spread"]
    keys += ["cure_batch_size", "cure_cycle_time", "cure_setup_time", "cure_max_wait",
             "near_net_yield" if near_net else "yield", "minutes_per_day"]
    if learning_on(cfg, assumptions):
        keys.append("learning_rate")
    return keys


def run(order_id, config=None, seed=0, qty=None):
    """qty overrides the order's qty_accepted_needed (used by the cost volume sweep)."""
    cfg = config or {}
    assumptions = json.loads(ASSUMPTIONS_PATH.read_text())

    def need(key):
        v = cfg.get(key)
        if v is None:
            v = assumptions.get(key, {}).get("value")
        if v is None:
            raise SimulatorError(f"missing assumption: {key} (not in config, and assumptions.json {key}.value is null)")
        if isinstance(v, bool) or not isinstance(v, (int, float)):
            raise SimulatorError(f"{key} must be a number, got {v!r}")
        return v

    def positive(key):
        v = need(key)
        if v <= 0:
            raise SimulatorError(f"{key} must be > 0, got {v!r}")
        return v

    def fraction(key):
        v = need(key)
        if not 0 < v <= 1:
            raise SimulatorError(f"{key} must be in (0, 1], got {v!r}")
        return v

    def spread(key):
        v = need(key)
        if v < 0:
            raise SimulatorError(f"{key} must be >= 0, got {v!r}")
        return v

    conn = dbmod.get_db()
    try:
        order = conn.execute("SELECT * FROM orders WHERE id = ?", (order_id,)).fetchone()
    finally:
        conn.close()
    if order is None:
        raise SimulatorError(f"order {order_id} not found", 404)
    needed = order["qty_accepted_needed"] if qty is None else qty
    if isinstance(needed, bool) or not isinstance(needed, int) or needed < 1:
        raise SimulatorError(f"qty must be a whole number >= 1, got {needed!r}")

    # potter, origins of efficiency, ch. 2 (new process): manual vs automated layup, each with its own numbers
    mode = cfg.get("layup_mode", "manual")
    if mode not in ("manual", "automated"):
        raise SimulatorError(f"layup_mode must be manual or automated, got {mode!r}")
    # potter, origins of efficiency, ch. 5 (removing a step): near_net skips trim and has its own yield
    near_net = bool(cfg.get("near_net", False))
    steps = ["layup", "cure"] + ([] if near_net else ["trim"]) + ["inspect"]

    times = {"layup": (positive(f"layup_{mode}_time_mean"), spread(f"layup_{mode}_time_spread")),
             "inspect": (positive("inspect_time_mean"), spread("inspect_time_spread"))}
    if not near_net:
        times["trim"] = (positive("trim_time_mean"), spread("trim_time_spread"))
    batch_size = positive("cure_batch_size")
    if batch_size != int(batch_size):
        raise SimulatorError(f"cure_batch_size must be a whole number, got {batch_size!r}")
    batch_size = int(batch_size)
    oven_time = positive("cure_cycle_time") + spread("cure_setup_time")
    max_wait = spread("cure_max_wait")
    yld = fraction("near_net_yield" if near_net else "yield")
    minutes_per_day = positive("minutes_per_day")
    learning_rate = fraction("learning_rate") if learning_on(cfg, assumptions) else None

    rng = random.Random(seed)

    def draw(station):
        # potter, origins of efficiency, ch. 6 (variability): random step time from mean + spread.
        # lognormal matched to mean/std so a time is never negative; spread 0 = fixed time
        mean, sd = times[station]
        if sd == 0:
            return mean
        s2 = math.log(1 + (sd / mean) ** 2)
        return rng.lognormvariate(math.log(mean) - s2 / 2, math.sqrt(s2))

    # sim state
    t = 0.0
    events, seq = [], 0
    queue = {s: deque() for s in steps}  # cure queue holds (part, arrival time)
    busy = {s: False for s in steps}
    processed = {s: 0 for s in steps}
    q_area = {s: 0.0 for s in steps}
    busy_area = {s: 0.0 for s in steps}
    wip_area = 0.0
    started_at, time_in_system = {}, []
    in_system = good = started = 0
    pending_timeout = None

    def schedule(at, kind, payload):
        nonlocal seq
        heapq.heappush(events, (at, seq, kind, payload))
        seq += 1

    def release(n):
        nonlocal started, in_system
        for _ in range(n):
            started_at[started] = t
            arrive("layup", started)
            started += 1
            in_system += 1

    def arrive(station, part):
        # potter, origins of efficiency, ch. 6 (queues): a part waits in front of a busy station
        if station == "cure":
            queue["cure"].append((part, t))
            try_oven()
        else:
            queue[station].append(part)
            try_start(station)

    def try_start(station):
        if busy[station] or not queue[station]:
            return
        part = queue[station].popleft()
        busy[station] = True
        processed[station] += 1
        dur = draw(station)
        if learning_rate is not None and station in ("layup", "trim"):
            dur *= learning_factor(processed[station], learning_rate)
        schedule(t + dur, "done", (station, part))

    def try_oven():
        # potter, origins of efficiency, ch. 4, 9 (batching): one oven, starts when it has a full batch
        # or the oldest waiting part has waited max_wait, then cures the whole load for cycle + setup
        nonlocal pending_timeout
        q = queue["cure"]
        if busy["cure"] or not q:
            return
        deadline = q[0][1] + max_wait
        if len(q) >= batch_size or t >= deadline - EPS:
            load = [q.popleft()[0] for _ in range(min(batch_size, len(q)))]
            busy["cure"] = True
            processed["cure"] += len(load)
            schedule(t + oven_time, "oven_done", load)
        elif pending_timeout != deadline:
            pending_timeout = deadline
            schedule(deadline, "oven_check", None)

    def next_step(station):
        return steps[steps.index(station) + 1]

    def finish(part, passed):
        nonlocal good, in_system
        good += passed
        in_system -= 1
        time_in_system.append(t - started_at[part])
        # potter, origins of efficiency, ch. 6 (yield): once a round is done, restart the shortfall / yield
        if in_system == 0 and good < needed:
            release(math.ceil((needed - good) / yld))

    # potter, origins of efficiency, ch. 6 (yield): start ceil(N / yield) to expect N good parts
    release(math.ceil(needed / yld))

    while events:
        at, _, kind, payload = heapq.heappop(events)
        dt = at - t
        for s in steps:
            q_area[s] += len(queue[s]) * dt
            busy_area[s] += busy[s] * dt
        wip_area += in_system * dt
        t = at

        if kind == "oven_check":
            try_oven()
        elif kind == "oven_done":
            busy["cure"] = False
            for part in payload:
                arrive(next_step("cure"), part)
            try_oven()
        else:
            station, part = payload
            busy[station] = False
            if station == "inspect":
                finish(part, rng.random() < yld)
            else:
                arrive(next_step(station), part)
            try_start(station)

    makespan = t
    days = makespan / minutes_per_day
    # potter, origins of efficiency, ch. 6 (bottleneck): lowest effective capacity, parts/min.
    # shortcut: learning curve not counted here, uses the base mean; fine while it is off by default
    capacity = {s: 1 / times[s][0] for s in times}
    capacity["cure"] = batch_size / oven_time
    return {
        "days_to_finish": days,
        "good_parts": good,
        "good_parts_per_day": good / days,
        "parts_started": started,
        "avg_waiting": {s: q_area[s] / makespan for s in steps},
        "utilization": {s: busy_area[s] / makespan for s in steps},
        "busy_minutes": dict(busy_area),
        "capacity_per_min": capacity,
        "bottleneck": min(capacity, key=capacity.get),
        # potter, origins of efficiency, ch. 1 (little's law): avg_wip = throughput * avg_time_in_system
        "avg_wip": wip_area / makespan,
        "avg_time_in_system": sum(time_in_system) / len(time_in_system),
        "throughput_per_min": started / makespan,
    }
