import json
import math
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import db as dbmod  # noqa: E402
import simulator  # noqa: E402
from simulator import SimulatorError, learning_factor, run  # noqa: E402

# made-up test values, not real-world numbers. oven (4 / 130 per min) is the bottleneck.
BASE = {
    "layup_mode": "manual",
    "layup_manual_time_mean": 10, "layup_manual_time_spread": 2,
    "trim_time_mean": 8, "trim_time_spread": 1.5,
    "inspect_time_mean": 5, "inspect_time_spread": 1,
    "cure_batch_size": 4, "cure_cycle_time": 120, "cure_setup_time": 10, "cure_max_wait": 60,
    "yield": 0.9, "near_net_yield": 0.9, "minutes_per_day": 480, "learning_rate": 0.8,
}


@pytest.fixture(autouse=True)
def sandbox(tmp_path, monkeypatch):
    monkeypatch.setattr(dbmod, "DB_PATH", tmp_path / "t.db")
    dbmod.reset_sandbox().close()  # sample order 1: 500 good parts
    # all-null assumptions so only config values are ever used
    a = json.loads(simulator.ASSUMPTIONS_PATH.read_text())
    for v in a.values():
        v["value"] = None
    p = tmp_path / "assumptions.json"
    p.write_text(json.dumps(a))
    monkeypatch.setattr(simulator, "ASSUMPTIONS_PATH", p)


def sim(seed=1, **kw):
    return run(1, {**BASE, **kw}, seed)


def test_same_seed_same_result():
    assert sim(seed=7) == sim(seed=7)
    assert sim(seed=7) != sim(seed=8)


def test_finishes_order_and_reports_oven_bottleneck():
    r = sim()
    assert r["good_parts"] >= 500
    assert r["bottleneck"] == "cure"
    assert max(r["utilization"], key=r["utilization"].get) == "cure"


def test_bigger_batch_raises_throughput_when_oven_is_bottleneck():
    assert sim(cure_batch_size=8)["good_parts_per_day"] > sim(cure_batch_size=4)["good_parts_per_day"] * 1.5


def test_near_net_does_not_raise_throughput_when_oven_is_bottleneck():
    base, nn = sim(), sim(near_net=True)
    assert nn["bottleneck"] == "cure" and "trim" not in nn["utilization"]
    assert nn["good_parts_per_day"] <= base["good_parts_per_day"] * 1.05


def test_lower_yield_starts_more_parts():
    hi, lo = sim(**{"yield": 0.9}), sim(**{"yield": 0.6})
    assert lo["parts_started"] > hi["parts_started"]
    assert lo["parts_started"] >= math.ceil(500 / 0.6)
    assert hi["parts_started"] >= math.ceil(500 / 0.9)


def test_littles_law():
    r = sim()
    expected = r["throughput_per_min"] * r["avg_time_in_system"]
    assert r["avg_wip"] == pytest.approx(expected, rel=0.10)


def test_learning_curve_makes_later_parts_faster():
    assert learning_factor(1, 0.8) == 1
    assert learning_factor(2, 0.8) == pytest.approx(0.8)
    assert learning_factor(100, 0.8) < learning_factor(10, 0.8)
    # layup bottleneck (fast oven) so the layup speedup shows in total layup work
    fast_oven = {"cure_batch_size": 50, "cure_cycle_time": 20, "cure_setup_time": 1}
    off, on = sim(**fast_oven), sim(learning_enabled=True, **fast_oven)
    layup_work = lambda r: r["utilization"]["layup"] * r["days_to_finish"]  # noqa: E731
    assert layup_work(on) < layup_work(off) * 0.5
    assert on["days_to_finish"] < off["days_to_finish"]


def test_missing_assumption_raises_clear_error():
    cfg = {k: v for k, v in BASE.items() if k != "minutes_per_day"}
    with pytest.raises(SimulatorError, match="missing assumption: minutes_per_day"):
        run(1, cfg, 1)
    cfg = {k: v for k, v in BASE.items() if k != "near_net_yield"}
    with pytest.raises(SimulatorError, match="missing assumption: near_net_yield"):
        run(1, {**cfg, "near_net": True}, 1)
    with pytest.raises(SimulatorError, match="missing assumption: learning_rate"):
        run(1, {**BASE, "learning_rate": None, "learning_enabled": True}, 1)


def test_unknown_order():
    with pytest.raises(SimulatorError, match="not found"):
        run(999, BASE, 1)
