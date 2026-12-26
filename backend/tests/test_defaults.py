"""What the page says about the real data/assumptions.json and saved prices, unlike the other tests' made-up values.
If an assumption changes on purpose, change these with it."""
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import db as dbmod  # noqa: E402
import optimize  # noqa: E402


def test_what_price_shocks_do_to_each_plan():
    dbmod.build()
    food = optimize.run(shocks=dict.fromkeys(("pork", "flour", "cabbage"), 50))["costs"]
    every = optimize.run(shocks=dict.fromkeys(optimize.SHOCKS, 50))
    assert (food["machine"], food["buy"]) == pytest.approx((0.462, 0.607), abs=0.001)
    assert (every["costs"]["machine"], every["costs"]["buy"]) == pytest.approx((0.553, 0.617), abs=0.001)
    assert every["break_even_qty"]["machine"] == pytest.approx(171, abs=1)


def test_each_way_and_what_an_hour_of_prep_adds():
    dbmod.build()
    r, none = optimize.run(), optimize.run(config={"prep_hours_per_day": 0})
    assert r["qty_per_day"] == 200 and r["best"] == "machine"
    assert (r["costs"]["hand"], r["costs"]["machine"], r["costs"]["buy"]) == pytest.approx((0.610, 0.418, 0.577), abs=0.001)
    assert (r["break_even_qty"]["hand"], r["break_even_qty"]["machine"]) == pytest.approx((214, 130), abs=1)
    assert r["costs"]["hand"] == none["costs"]["hand"]  # it fits in the 4 hours a folder is paid anyway
    assert r["costs"]["machine"] - none["costs"]["machine"] == pytest.approx(16.98 / 200)  # an hour's pay more


def test_what_one_and_two_folders_cost_and_can_fold():
    dbmod.build()
    one, two = optimize.run()["staff"], optimize.run(config={"folders": 2})["staff"]
    assert one == {"folders": 1, "cost": pytest.approx(0.610, abs=0.001), "most_per_day": 1225, "needed": 1}  # 7 hours of 175
    assert two == {"folders": 2, "cost": pytest.approx(0.610 + 4 * 16.98 / 200, abs=0.001), "most_per_day": 2625, "needed": 2}


def test_what_it_costs_to_open_and_when_that_is_back():
    dbmod.build()
    s = optimize.run()["setup"]
    assert s["total"] == 6504 + 130_000 + 70_000 + 9760 + 10_000 + 4084 == 230_348  # the last one is the machine
    # ($1.10 - $0.4182) x 200 a day x 363 days = $49,500 a year. / 230,348, and 230,348 / 4,125 a month
    assert (s["roi"], s["payback_months"]) == pytest.approx((0.2149, 55.8), rel=0.005)
    lean = s["lean"]
    assert lean["total"] == 3252 + 75_000 + 25_000 + 6741 + 5000 + 4084 == 119_077
    assert (lean["roi"], lean["payback_months"]) == pytest.approx((0.4157, 28.9), rel=0.005)  # 49,500 / 119,077, and 119,077 / 4,125
    assert s["machine"]["vs"] == "buy" and s["machine"]["payback_days"] == pytest.approx(128, abs=1)


def test_the_parts_add_up_to_each_cost():
    dbmod.build()
    for pct in (0, 50):
        r = optimize.run(shocks=dict.fromkeys(optimize.SHOCKS, pct))
        assert {m: parts and sum(parts.values()) for m, parts in r["breakdown"].items()} == pytest.approx(r["costs"])


def test_mixing_costs_more_than_the_machine_alone():
    dbmod.build()
    now, half = optimize.run(), optimize.run(config={"hand_share": 0.5})
    assert now["costs"]["mixed"] is None and (half["best"], half["runner_up"]) == ("machine", "buy")
    # a folder's 4 hours instead of the operator's hour of prep, and 100 fewer on the machine
    assert (half["costs"]["mixed"] - half["costs"]["machine"]) * 200 == pytest.approx(16.98 * (4 - 1 - 100 / 4800))


def test_the_machine_loses_when_its_operator_is_paid_a_folders_shift():
    dbmod.build()
    none, shift = (optimize.run(config={"operator_min_shift_hours": h}) for h in (0, 4))
    assert none["qty_per_day"] == 200
    assert none["best"] == "machine" and none["break_even_qty"]["machine"] == pytest.approx(130, abs=1)
    assert shift["best"] == "buy" and shift["break_even_qty"]["machine"] == pytest.approx(222, abs=3)


def test_where_the_machine_stops_winning():
    dbmod.build()
    r = optimize.run()
    flips = r["flips"]
    assert (r["best"], r["runner_up"], flips["under_qty"]["to"]) == ("machine", "buy", "buy")
    # the frozen cost buys the operator 3.4149 hours a day: 1 of prep, 0.5 of setup, and folding 200 in the rest
    assert (flips["operator_hours"], flips["machine_rate_per_hr"], flips["under_qty"]["qty"]) == pytest.approx((3.4149, 104.44, 130.31), abs=0.005)
    for keeps, loses in [({"operator_min_shift_hours": 3.41}, {"operator_min_shift_hours": 3.42}),
                         ({"machine_rate_per_hr": 105}, {"machine_rate_per_hr": 104})]:
        assert (optimize.run(config=keeps)["best"], optimize.run(config=loses)["best"]) == ("machine", "buy")
    assert (optimize.run(qty_per_day=131)["best"], optimize.run(qty_per_day=130)["best"]) == ("machine", "buy")


def test_at_1000_a_day_the_runner_up_is_not_who_wins_under_the_flip_volume():
    dbmod.build()
    r = optimize.run(qty_per_day=1000)
    assert (r["best"], r["runner_up"]) == ("machine", "hand")
    assert r["flips"]["under_qty"] == {"qty": pytest.approx(130.31, abs=0.005), "to": "buy"}
