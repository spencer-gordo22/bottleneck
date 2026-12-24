import json
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import cost  # noqa: E402
import db as dbmod  # noqa: E402
import simulator  # noqa: E402
from simulator import SimulatorError, required_keys, run  # noqa: E402

# made-up service day, not real numbers: 20 orders/hr x 10 = 200 dumplings/hr ordered for 3 hours.
# steamer 25 per 10 min = 150/hr, so steam is the constraint; fold 300/hr is not.
DAY = {
    "orders_per_hour": [20, 20, 20], "dumplings_per_order": 10,
    "fold_rate_per_hr": 300, "fold_cv_hand": 0.3, "machine_rate_per_hr": 900, "fold_cv_machine": 0.05,
    "steamer_capacity": 25, "steam_minutes": 10, "steam_max_wait_minutes": 5,
    "serve_minutes_per_order": 1, "serve_cv": 0.3,
}
SEEDS = range(5)


@pytest.fixture(autouse=True)
def null_assumptions(tmp_path, monkeypatch):
    a = json.loads(cost.ASSUMPTIONS_PATH.read_text())
    for v in a.values():
        v["value"] = None
    p = tmp_path / "assumptions.json"
    p.write_text(json.dumps(a))
    monkeypatch.setattr(cost, "ASSUMPTIONS_PATH", p)
    monkeypatch.setattr(dbmod, "DB_PATH", tmp_path / "t.db")
    dbmod.reset_sandbox().close()  # the simulator reads the objects, seeded from the all-null file


@pytest.mark.parametrize("seed", SEEDS)
def test_doubling_the_steamer_moves_the_bottleneck(seed):
    before = run(DAY, "hand", seed)
    after = run({**DAY, "steamer_capacity": 50}, "hand", seed)
    assert before["bottleneck"] == "steam" and after["bottleneck"] == "fold"
    assert after["dumplings_served"] > before["dumplings_served"]
    assert after["stations"]["steam"]["max_queue"] < before["stations"]["steam"]["max_queue"]


@pytest.mark.parametrize("seed", SEEDS)
def test_machine_mode_raises_fold_throughput(seed):
    slow = {**DAY, "fold_rate_per_hr": 150, "steamer_capacity": 50}  # hand folding is the constraint
    hand, machine = run(slow, "hand", seed), run(slow, "machine", seed)
    assert hand["bottleneck"] == "fold"
    assert machine["stations"]["fold"]["processed"] > hand["stations"]["fold"]["processed"]
    assert machine["stations"]["fold"]["avg_wait_minutes"] < hand["stations"]["fold"]["avg_wait_minutes"]


def test_same_seed_same_result():
    assert run(DAY, "hand", 7) == run(DAY, "hand", 7)
    assert run(DAY, "hand", 7) != run(DAY, "hand", 8)


def test_output_shape_and_counts():
    r = run(DAY, "hand", 0)
    assert set(r["stations"]) == {"fold", "steam", "serve"}
    for s in r["stations"].values():
        assert 0 <= s["utilization"] <= s["busy"] <= 1 and s["max_queue"] >= 0 and s["avg_wait_minutes"] >= 0
    assert r["dumplings_ordered"] == r["orders_ordered"] * 10
    assert r["dumplings_served"] <= r["dumplings_ordered"] and r["service_minutes"] == 180
    assert r["stations"]["serve"]["processed"] == r["orders_served"]


def test_flow_never_creates_dumplings():
    r = run({**DAY, "fold_cv_hand": 0, "serve_cv": 0}, "hand", 0)
    assert r["stations"]["steam"]["processed"] <= r["stations"]["fold"]["processed"] <= r["dumplings_ordered"]


def test_missing_and_bad_values():
    with pytest.raises(SimulatorError) as e:
        run({}, "hand")
    assert all(k in str(e.value) for k in required_keys("hand"))
    assert "machine_rate_per_hr" in str(pytest.raises(SimulatorError, run, {}, "machine").value)
    for bad, match in [({"orders_per_hour": []}, "orders_per_hour"), ({"orders_per_hour": [1, -1]}, "orders_per_hour"),
                       ({"steamer_capacity": 2.5}, "steamer_capacity"), ({"steam_minutes": 0}, "steam_minutes"),
                       ({"fold_cv_hand": -1}, "fold_cv_hand")]:
        with pytest.raises(SimulatorError, match=match):
            run({**DAY, **bad}, "hand")
    with pytest.raises(SimulatorError, match="mode"):
        run(DAY, "robot")
    with pytest.raises(SimulatorError, match="seed"):
        run(DAY, "hand", "x")


def test_simulate_route():
    from app import app
    c = app.test_client()
    r = c.post("/api/simulate", json={"config": DAY, "mode": "machine", "seed": 3})
    assert r.status_code == 200 and r.json["ok"] and r.json["mode"] == "machine" and r.json["seed"] == 3
    assert c.post("/api/simulate", json={"config": DAY}).json["mode"] == "hand"  # default
    r = c.post("/api/simulate", json={"config": {}, "mode": "hand"})
    assert r.status_code == 400 and "missing assumptions" in r.json["error"]
