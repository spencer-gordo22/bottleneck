import json
import math
import statistics
import sys
from functools import partial
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import cost  # noqa: E402
import db as dbmod  # noqa: E402
import ontology  # noqa: E402
import scenario  # noqa: E402
import simulator  # noqa: E402
from errors import ApiError  # noqa: E402
from simulator import SimulatorError, required_keys, run, run_days  # noqa: E402
from test_scenario import C  # noqa: E402  made-up cost config

# made-up service day, not real numbers: 20 orders/hr x 10 = 200 dumplings/hr ordered for 3 hours.
# steamer 25 per 10 min = 150/hr, so steam is the constraint; fold 300/hr is not.
DAY = {
    "orders_per_hour": [20, 20, 20], "dumplings_per_order": 10, "folders": 1,
    "fold_rate_per_hr": 300, "fold_cv_hand": 0.3, "machine_rate_per_hr": 900, "fold_cv_machine": 0.05,
    "steamers": 1, "steamer_capacity": 25, "steam_minutes": 10, "steam_max_wait_minutes": 5,
    "serve_minutes_per_order": 1, "serve_cv": 0.3,
    # practice changes nothing here: an experienced folder is as fast as a new one
    "learning_rate": 0, "first_batch": 1, "qty_per_day": 1, "open_days_per_week": 1,
}
SEEDS = range(5)
to_order = partial(run, fold_ahead=False)


@pytest.fixture(autouse=True)
def null_assumptions(tmp_path, monkeypatch):
    a = json.loads(cost.ASSUMPTIONS_PATH.read_text())
    for v in a.values():
        v["value"] = None
    p = tmp_path / "assumptions.json"
    p.write_text(json.dumps(a))
    monkeypatch.setattr(cost, "ASSUMPTIONS_PATH", p)
    dbmod.build()  # the simulator reads the objects, seeded from the all-null file


@pytest.mark.parametrize("twice", [{"steamer_capacity": 50}, {"steamers": 2}])
@pytest.mark.parametrize("seed", SEEDS)
def test_doubling_the_steamer_moves_the_bottleneck(seed, twice):
    before = to_order(DAY, "hand", seed)
    after = to_order({**DAY, **twice}, "hand", seed)
    assert before["bottleneck"] == "steam" and after["bottleneck"] == "fold"
    assert after["orders_served"] > before["orders_served"]
    assert after["stations"]["steam"]["max_queue"] < before["stations"]["steam"]["max_queue"]


@pytest.mark.parametrize("seed", SEEDS)
def test_machine_mode_raises_fold_throughput(seed):
    slow = {**DAY, "fold_rate_per_hr": 150, "steamer_capacity": 50}  # hand folding is the constraint
    hand, machine = to_order(slow, "hand", seed), to_order(slow, "machine", seed)
    assert hand["bottleneck"] == "fold"
    assert machine["stations"]["fold"]["processed"] > hand["stations"]["fold"]["processed"]
    assert machine["stations"]["fold"]["avg_wait_minutes"] < hand["stations"]["fold"]["avg_wait_minutes"]


def test_same_seed_same_result():
    assert to_order(DAY, "hand", 7) == to_order(DAY, "hand", 7)
    assert to_order(DAY, "hand", 7) != to_order(DAY, "hand", 8)


LEARNS = {"fold_cv_new": 0.6, "learning_rate": 0.2, "first_batch": 100, "qty_per_day": 10, "open_days_per_week": 5}  # made-up


@pytest.mark.parametrize("practice, cv", [("new", 0.6), ("experienced", 0.3)])
def test_practice_makes_folding_faster_and_steadier(practice, cv, monkeypatch):
    day = {**DAY, **LEARNS, "serve_cv": 0}  # only folding is random
    drawn, real = [], simulator.random.Random.lognormvariate
    monkeypatch.setattr(simulator.random.Random, "lognormvariate", lambda *a: drawn.append(real(*a)) or drawn[-1])
    r = to_order(day, "hand", 7, practice=practice)
    rate = 300 if practice == "new" else 300 / 0.8 ** math.log2((100 + 10 * 5 * 15) / 100)  # after 15 weeks: week 16
    assert (r["practice"], r["fold_rate_per_hr"], r["fold_cv"]) == (practice, pytest.approx(rate), cv)
    assert statistics.mean(drawn) == pytest.approx(60 / rate, rel=0.1)
    assert statistics.stdev(drawn) / statistics.mean(drawn) == pytest.approx(cv, rel=0.2)


def test_an_experienced_folder_is_the_scenarios_week_16():
    week_16 = scenario.run({}, 100, {**C, **LEARNS})["learning"]["week_16"]
    r = to_order({**DAY, **LEARNS, "fold_rate_per_hr": C["fold_rate_per_hr"], "qty_per_day": 100})
    assert r["practice"] == "experienced" and r["fold_rate_per_hr"] == week_16["fold_rate_per_hr"] > C["fold_rate_per_hr"]


def test_practice_is_checked_and_only_matters_by_hand_and_to_order():
    with pytest.raises(SimulatorError, match="practice"):
        run(DAY, practice="expert")
    assert "fold_cv_new" in str(pytest.raises(SimulatorError, to_order, {}, practice="new").value)
    for bad in ({"learning_rate": 1}, {"first_batch": 0}, {"qty_per_day": "x"}):
        with pytest.raises(ApiError, match=list(bad)[0]):
            to_order({**DAY, **bad})
    for day in (partial(run, {**DAY, **LEARNS}), partial(to_order, {**DAY, **LEARNS}, "machine")):
        assert day(practice="new") == day(practice="experienced") and day()["practice"] is None
    assert run({**DAY, **LEARNS})["fold_rate_per_hr"] == 300  # ahead is at the cost model's rate


@pytest.mark.parametrize("steamers", [1, 2, 3])
def test_output_shape_and_counts(steamers):
    r = to_order({**DAY, "steamers": steamers}, "hand", 0)
    assert set(r["stations"]) == {"fold", "steam", "serve"}
    for s in r["stations"].values():
        assert 0 <= s["utilization"] <= s["busy"] <= 1 and s["max_queue"] >= 0 and s["avg_wait_minutes"] >= 0
    assert r["orders_unserved"] == r["orders_ordered"] - r["orders_served"] >= 0 and r["service_minutes"] == 180
    assert r["stations"]["serve"]["processed"] == r["orders_served"]


def test_flow_never_creates_dumplings():
    r = to_order({**DAY, "fold_cv_hand": 0, "serve_cv": 0}, "hand", 0)
    assert r["stations"]["steam"]["processed"] <= r["stations"]["fold"]["processed"] <= r["orders_ordered"] * 10


def test_missing_and_bad_values():
    with pytest.raises(SimulatorError) as e:
        to_order({}, "hand")
    assert all(k in str(e.value) for k in required_keys("experienced"))
    assert "machine_rate_per_hr" in str(pytest.raises(SimulatorError, to_order, {}, "machine").value)
    for bad, match in [({"orders_per_hour": []}, "orders_per_hour"), ({"orders_per_hour": [1, -1]}, "orders_per_hour"),
                       ({"steamer_capacity": 2.5}, "steamer_capacity"), ({"steam_minutes": 0}, "steam_minutes"),
                       ({"fold_cv_hand": -1}, "fold_cv_hand"), ({"folders": 0}, "folders"), ({"folders": 1.5}, "folders"),
                       ({"folders": 1e10}, "folders")]:
        with pytest.raises(SimulatorError, match=match):
            to_order({**DAY, **bad}, "hand")
    with pytest.raises(SimulatorError, match="mode"):
        to_order(DAY, "robot")
    with pytest.raises(SimulatorError, match="seed"):
        to_order(DAY, "hand", "x")
    with pytest.raises(SimulatorError, match="fold_ahead"):
        run(DAY, fold_ahead="no")


@pytest.mark.parametrize("bad", [
    {"orders_per_hour": [1e300]}, {"orders_per_hour": [math.inf]}, {"dumplings_per_order": math.nan}, {"dumplings_per_order": 10**400},
    {"steamer_capacity": math.inf}, {"steam_minutes": math.nan}, {"fold_rate_per_hr": math.inf}, {"fold_cv_hand": 1e200},
])
def test_numbers_no_shop_has_are_an_error(bad):
    with pytest.raises(SimulatorError, match=f"{list(bad)[0]} must be"):
        to_order({**DAY, **bad})


@pytest.mark.parametrize("bad", [0, 4, 1.5, True, "2", math.nan])
def test_steamers_are_a_whole_number_from_1_to_3(bad):
    with pytest.raises(ApiError, match="^steamers must be a whole number from 1 to 3$"):
        run({**DAY, "steamers": bad})
    assert run({**DAY, "steamers": 3.0}) == run({**DAY, "steamers": 3})


def test_a_day_too_big_for_the_server_is_an_error():
    day = {**DAY, "orders_per_hour": [1], "dumplings_per_order": simulator.MOST}
    assert run(day)["fold_ahead"]
    with pytest.raises(SimulatorError, match="^the kitchen simulator stops at 5,000 dumplings a day: lower the dumplings a day$"):
        run({**day, "dumplings_per_order": simulator.MOST + 1})
    with pytest.raises(SimulatorError, match="^the kitchen simulator stops at 5,000 dumplings a day: lower "):
        run({**day, "orders_per_hour": [0.001], "dumplings_per_order": simulator.MOST + 1})  # rare, but it would all come at once
    shares = [n * (1000 / 22) for n in (3, 6, 1, 6, 6)]
    assert sum(shares) > 1000  # by a hair: 1,000 orders of 5, spread over the hours
    assert run({**DAY, "orders_per_hour": shares, "dumplings_per_order": 5})["orders_ordered"]


def test_simulate_route():
    from app import app
    c = app.test_client()
    r = c.post("/api/simulate", json={"config": DAY, "mode": "machine", "seed": 3})
    assert r.status_code == 200 and r.json["ok"] and r.json["mode"] == "machine" and r.json["seed"] == 3
    assert c.post("/api/simulate", json={"config": DAY}).json["mode"] == "hand"  # default
    r = c.post("/api/simulate", json={"config": {**DAY, "fold_cv_new": 0.3}, "fold_ahead": False, "practice": "new"}).json
    assert (r["fold_ahead"], r["practice"]) == (False, "new")
    r = c.post("/api/simulate", json={"config": {}, "mode": "hand"})
    assert r.status_code == 400 and "missing assumptions" in r.json["error"]


CALM = {
    **DAY, "orders_per_hour": [1, 1, 1], "dumplings_per_order": 6,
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
    r = to_order(CALM, "hand", seed)
    # one order, in minutes past the hour. each is out before the next one comes in, so all three go the same way:
    #   30      6 dumplings ordered
    #   31-36   one folded each minute              fold busy 6 x 1 = 6
    #   36      the 6th fills the steamer (15 minute limit not reached), so it starts
    #   36-46   steaming                            steam busy 10
    #   46-48   serving                             serve busy 2
    # the day is 3 x 60 = 180 minutes
    assert r["service_minutes"] == 180
    assert (r["orders_ordered"], r["orders_served"], r["orders_unserved"]) == (3, 3, 0)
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


def test_two_folders_fold_two_at_once_worked_out_by_hand(at_half_past):
    two = {**CALM, "folders": 2}
    r = to_order(two)
    # as above, but the 6 ordered at 30 are folded two a minute: at 31, 31, 32, 32, 33 and 33. steamed 33-43, served 43-45
    assert r["orders_served"] == 3
    fold, steam = r["stations"]["fold"], r["stations"]["steam"]
    assert fold["utilization"] == fold["busy"] == pytest.approx(3 * 3 / 180)  # both of them, 3 minutes an order
    assert fold["avg_wait_minutes"] == steam["avg_wait_minutes"] == pytest.approx(1)  # 0 + 0 + 1 + 1 + 2 + 2 = 6 over 6
    assert (fold["max_queue"], fold["processed"]) == (4, 18)
    ahead = run(two)  # 18 minutes of folding between them
    assert ahead["folded_stock"] == {"at_open": 18, "hours": pytest.approx(18 / 60 / 2)}
    assert ahead["stations"] == run(CALM)["stations"]
    for settings in ({"fold_ahead": False}, {}):  # it's still one machine, whoever is on shift
        assert run(two, "machine", **settings) == run(CALM, "machine", **settings)


# all at 30 minutes past the hour from the stock, 6 to a steamer for 10 minutes, part-full after 3 minutes. in minutes an order:
@pytest.mark.parametrize("steamers, order, on, used, waited, most", [
    (1, 10, 20, 10 + 10 * 4 / 6, 4 * 10, 4),  # 30 a full 6, 40 the other 4
    (2, 10, 20, 10 + 10 * 4 / 6, 4 * 3, 4),  # 30 a full 6, 33 the other 4 in the second one while the first is still on
    (2, 15, 30, 10 + 10 + 5, 3 * 10, 3),  # 30 two full ones, 40 the last 3: past their 3 minutes, but none was free
    (3, 15, 30, 10 + 10 + 5, 3 * 3, 3),  # 30 two full ones, 33 the last 3 in the third
])
def test_steamers_work_side_by_side_worked_out_by_hand(steamers, order, on, used, waited, most, at_half_past):
    r = run({**CALM, "steam_max_wait_minutes": 3, "steamers": steamers, "dumplings_per_order": order})
    s = r["stations"]["steam"]
    assert r["orders_served"] == 3 and s["processed"] == 3 * order
    # shares of what all the steamers could do in the 180 minutes, not of one
    assert (s["busy"], s["utilization"]) == pytest.approx((3 * on / 180 / steamers, 3 * used / 180 / steamers))
    assert s["avg_wait_minutes"] == pytest.approx(waited / order) and s["max_queue"] == most


def test_each_load_waits_for_its_own_oldest_dumpling(at_half_past):
    # 8 ordered at 30, folded at 31, 32 ... 38, and a steamer goes in part-full after 2.5 minutes:
    #   33.5   31, 32 and 33 in the first one         waited 2.5 + 1.5 + 0.5 = 4.5
    #   36.5   34, 35 and 36 in the second            4.5, counted from the 34 and not from the 31
    #   43.5   37 and 38, when the first is out       6.5 + 5.5 = 12
    r = to_order({**CALM, "steam_max_wait_minutes": 2.5, "steamers": 2, "dumplings_per_order": 8})
    s = r["stations"]["steam"]
    assert r["orders_served"] == 3 and s["avg_wait_minutes"] == pytest.approx((4.5 + 4.5 + 12) / 8)
    assert (s["busy"] * 360, s["utilization"] * 360) == pytest.approx((3 * 30, 3 * 10 * (3 + 3 + 2) / 6))


@pytest.mark.parametrize("seed", SEEDS)
def test_one_folder_too_few_is_a_busy_day_two_can_handle(seed):
    one, two, lots = (to_order({**TEN_TIMES, "folders": n}, "hand", seed) for n in (1, 2, 10**9))
    assert one["bottleneck"] == "fold" and one["orders_served"] < two["orders_served"] <= lots["orders_served"]
    assert 0 < lots["stations"]["fold"]["utilization"] < two["stations"]["fold"]["utilization"] <= one["stations"]["fold"]["utilization"]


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
    r = to_order(CALM)
    assert r["order"] == list(line)
    assert r["orders_served"] == 3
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
        to_order(DAY)


# made-up quiet day of 1-2 orders an hour x 10 dumplings: at 10x, hand folding's 100/hr falls behind and steaming's 300/hr doesn't
TEN_TIMES = {**DAY, "orders_per_hour": [n * 10 for n in (1, 2, 1)], "fold_rate_per_hr": 100, "steamer_capacity": 50}


@pytest.mark.parametrize("seed", SEEDS)
def test_at_ten_times_the_orders_folding_holds_up_the_day_only_when_done_to_order(seed):
    for mode, rate in (("hand", 100), ("machine", 900)):
        ahead, order = run(TEN_TIMES, mode, seed), to_order(TEN_TIMES, mode, seed)
        assert ahead["stations"]["fold"] is None and ahead["bottleneck"] != "fold"
        assert ahead["orders_ordered"] == order["orders_ordered"]  # the same day
        assert ahead["orders_served"] >= order["orders_served"]
        stock = ahead["orders_ordered"] * 10  # all of it folded before opening
        assert ahead["folded_stock"] == {"at_open": stock, "hours": pytest.approx(stock / rate)}
        assert order["folded_stock"] is None
    assert to_order(TEN_TIMES, "hand", seed)["bottleneck"] == "fold"


def test_a_day_folded_ahead_worked_out_by_hand(at_half_past):
    r = run(CALM)  # the default
    # 30 all 6 ordered fill the steamer straight from the stock, 40 steamed, 42 served
    assert r["fold_ahead"] and r["folded_stock"] == {"at_open": 18, "hours": pytest.approx(18 / 60)}
    assert r["order"] == ["fold", "steam", "serve"]
    assert {s: x and (x["busy"] * 180, x["avg_wait_minutes"]) for s, x in r["stations"].items()} == {
        "fold": None, "steam": (pytest.approx(30), 0), "serve": (pytest.approx(6), 0)}
    assert r["orders_served"] == 3 and r["bottleneck"] == "steam"


@pytest.mark.parametrize("seed", SEEDS)
def test_at_ten_times_the_orders_a_new_folder_falls_further_behind(seed):
    day = {**TEN_TIMES, **LEARNS}
    new, experienced = (to_order(day, "hand", seed, practice=p) for p in ("new", "experienced"))
    assert new["stations"]["fold"]["utilization"] > experienced["stations"]["fold"]["utilization"]
    assert new["orders_unserved"] > experienced["orders_unserved"]


def numbers(r, at=""):
    """Every number in an answer by where it is, like {".stations.steam.busy": 0.5}."""
    if isinstance(r, dict):
        return {path: x for k in r for path, x in numbers(r[k], f"{at}.{k}").items()}
    return {at: r} if isinstance(r, (int, float)) else {}


@pytest.mark.parametrize("settings", [{}, {"mode": "machine"}, {"fold_ahead": False}, {"fold_ahead": False, "practice": "new"}])
def test_many_days_give_the_average_and_range_of_the_single_ones(settings, monkeypatch):
    reads, real = [], ontology._read
    monkeypatch.setattr(ontology, "_read", lambda fn: reads.append(1) or real(fn))
    day = {**TEN_TIMES, **LEARNS}
    many = run_days(day, seed=5, **settings)
    assert len(reads) == 1 and many["days"] == 30
    assert many == run_days(day, seed=5, **settings) != run_days(day, seed=6, **settings)
    got, days = numbers(many), [numbers(run(day, seed=s, **settings)) for s in range(5, 35)]
    ranged = [k for k in days[0] if k + ".avg" in got]
    assert {".stations.steam.utilization", ".stations.steam.max_queue", ".orders_served"} < set(ranged)
    for k in ranged:
        values = [d[k] for d in days]
        assert (got[k + ".min"], got[k + ".max"]) == (min(values), max(values))
        assert got[k + ".avg"] == pytest.approx(statistics.fmean(values)) and min(values) <= got[k + ".avg"] <= max(values)
    assert {k: got[k] for k in days[0] if k not in ranged} == {k: x for k, x in days[0].items() if k not in ranged}
    assert many["orders_served"]["min"] < many["orders_served"]["max"]
    uses = {s: x["utilization"]["avg"] for s, x in many["stations"].items() if x}
    assert many["bottleneck"] == max(uses, key=uses.get)
