import json
import statistics
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import cost  # noqa: E402
import db as dbmod  # noqa: E402
import ontology  # noqa: E402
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
    dbmod.build()  # the simulator reads the objects, seeded from the all-null file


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


PRACTICE = {"fold_cv_new": 0.6, "learning_rate": 0.2, "first_batch": 100}  # made-up


def test_a_new_folder_varies_more_and_the_seed_still_fixes_the_day(monkeypatch):
    day = {**DAY, **PRACTICE, "serve_cv": 0}  # only folding is random
    drawn, real = [], simulator.random.Random.lognormvariate
    monkeypatch.setattr(simulator.random.Random, "lognormvariate", lambda *a: drawn.append(real(*a)) or drawn[-1])

    def spread(**folder):
        drawn.clear()
        a = run({**day, **folder}, "hand", 7)
        times = list(drawn)
        assert a == run({**day, **folder}, "hand", 7)  # same seed, same day
        assert statistics.stdev(times) / statistics.mean(times) == pytest.approx(a["fold_cv"], rel=0.2)
        assert statistics.mean(times) == pytest.approx(60 / DAY["fold_rate_per_hr"], rel=0.1)  # steadier, not faster
        return a["fold_cv"]
    new, one_doubling, experienced = spread(dumplings_folded=0), spread(dumplings_folded=200), spread()
    assert (new, one_doubling, experienced) == pytest.approx((0.6, 0.3 + 0.3 * 0.8, 0.3))


def test_folder_experience_is_checked_and_only_matters_by_hand():
    with pytest.raises(SimulatorError, match="fold_cv_new, learning_rate, first_batch"):
        run({**DAY, "dumplings_folded": 0}, "hand")
    for bad in ({"dumplings_folded": -1}, {"dumplings_folded": "x"}, {"dumplings_folded": 0, "first_batch": "x"}):
        with pytest.raises(SimulatorError, match=list(bad)[-1]):
            run({**DAY, **PRACTICE, **bad}, "hand")
    assert run({**DAY, "dumplings_folded": 0}, "machine", 1) == run(DAY, "machine", 1)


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


CALM = {
    "orders_per_hour": [1, 1, 1], "dumplings_per_order": 6,
    "fold_rate_per_hr": 60, "fold_cv_hand": 0,  # 1 minute a dumpling
    "steamer_capacity": 6, "steam_minutes": 10, "steam_max_wait_minutes": 15,
    "serve_minutes_per_order": 2, "serve_cv": 0,
}


@pytest.fixture
def at_half_past(monkeypatch):
    # no setting turns random arrivals off, so this pins them: each hour's one order comes in at half past
    monkeypatch.setattr(simulator.random.Random, "expovariate", lambda self, rate: 0.5 / rate)


@pytest.mark.parametrize("seed", SEEDS)
def test_a_day_worked_out_by_hand(seed, at_half_past):
    r = run(CALM, "hand", seed)
    # one order, in minutes past the hour. each is out before the next one comes in, so all three go the same way:
    #   30      6 dumplings ordered
    #   31-36   one folded each minute              fold busy 6 x 1 = 6
    #   36      the 6th fills the steamer (15 minute limit not reached), so it starts
    #   36-46   steaming                            steam busy 10
    #   46-48   serving                             serve busy 2
    # the day is 3 x 60 = 180 minutes
    assert r["service_minutes"] == 180
    assert (r["orders_ordered"], r["orders_served"], r["dumplings_served"]) == (3, 3, 3 * 6)
    fold, steam, serve = (r["stations"][s] for s in ("fold", "steam", "serve"))
    assert fold["busy"] * 180 == pytest.approx(18)  # 3 x 6
    assert steam["busy"] * 180 == pytest.approx(30)  # 3 x 10
    assert serve["busy"] * 180 == pytest.approx(6)  # 3 x 2
    # folded at 31, 32, 33, 34, 35, 36 and steamed at 36: they wait 5 + 4 + 3 + 2 + 1 + 0 = 15 minutes, 15 / 6 = 2.5 each
    assert steam["avg_wait_minutes"] == pytest.approx(2.5)
    # all 6 come in at 30 and start folding at 30, 31, ... 35: they wait 0 + 1 + 2 + 3 + 4 + 5 = 15, again 2.5 each
    assert fold["avg_wait_minutes"] == pytest.approx(2.5)
    assert serve["avg_wait_minutes"] == pytest.approx(0)  # nobody ahead of it
    assert steam["utilization"] == pytest.approx(steam["busy"])  # every load is a full 6 of 6
    assert r["bottleneck"] == "steam"  # 30 > 18 > 6


def rewire(*feeds):
    """The shop's stations feed each other this way only."""
    conn = dbmod.get_db(write=True)
    with conn:
        conn.execute("DELETE FROM links WHERE link_name = 'feeds'")
        conn.executemany(ontology.INSERT_LINK, [("station", a, "feeds", "station", b, "{}") for a, b in feeds])
    conn.close()


@pytest.mark.parametrize("line, waits", [
    # 30 ordered and served, 32 all 6 to fold, 33-38 folded one a minute, 38 a full steamer, 48 out
    (("serve", "fold", "steam"), {"serve": 0, "fold": 2.5, "steam": 2.5}),
    # 30 a full steamer, 40 all 6 to fold, 41-46 folded, 46-48 served once the 6th is
    (("steam", "fold", "serve"), {"steam": 0, "fold": 2.5, "serve": 0}),
])
def test_the_feeds_links_set_the_way_work_goes(line, waits, at_half_past):
    rewire(*zip(line, line[1:]))
    r = run(CALM)
    assert (r["orders_served"], r["dumplings_served"]) == (3, 3 * 6)
    assert {s: x["avg_wait_minutes"] for s, x in r["stations"].items()} == pytest.approx(waits)
    assert {s: x["processed"] for s, x in r["stations"].items()} == {"fold": 18, "steam": 18, "serve": 3}
    assert {s: x["busy"] * 180 for s, x in r["stations"].items()} == pytest.approx({"fold": 18, "steam": 30, "serve": 6})


def test_a_broken_chain_of_stations_is_an_error():
    from app import app
    for feeds in ([("fold", "steam")], [("fold", "steam"), ("steam", "serve"), ("serve", "fold")]):  # a gap, a loop
        rewire(*feeds)
        r = app.test_client().post("/api/simulate", json={"config": DAY})
        assert r.status_code == 400 and "one chain" in r.json["error"]
    conn = dbmod.get_db(write=True)
    with conn:
        conn.execute("DELETE FROM links WHERE to_id = 'serve'")
    conn.close()
    rewire(("fold", "steam"))
    with pytest.raises(SimulatorError, match="needs the stations fold, steam, serve, the shop has fold, steam"):
        run(DAY)
