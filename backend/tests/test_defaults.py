"""What the page says about the real data/assumptions.json and saved prices, unlike the other tests' made-up values.
If an assumption changes on purpose, change these with it."""
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import cost  # noqa: E402
import db as dbmod  # noqa: E402
import optimize  # noqa: E402


def test_what_price_shocks_do_to_each_plan():
    dbmod.build()
    food = optimize.run(shocks=dict.fromkeys(("pork", "flour", "cabbage"), 50))["costs"]
    every = optimize.run(shocks=dict.fromkeys(optimize.SHOCKS, 50))
    assert (food["machine"], food["buy"]) == pytest.approx((0.465, 0.623), abs=0.001)
    assert (every["costs"]["machine"], every["costs"]["buy"]) == pytest.approx((0.556, 0.633), abs=0.001)
    assert every["break_even_qty"]["machine"] == pytest.approx(166, abs=1)


def test_each_way_and_what_an_hour_of_prep_adds():
    dbmod.build()
    r, none = optimize.run(), optimize.run(config={"prep_hours_per_day": 0})
    assert r["qty_per_day"] == 200 and r["best"] == "machine"
    assert (r["costs"]["hand"], r["costs"]["machine"], r["costs"]["buy"]) == pytest.approx((0.611, 0.420, 0.593), abs=0.001)
    assert (r["break_even_qty"]["hand"], r["break_even_qty"]["machine"]) == pytest.approx((207, 127), abs=1)
    assert r["costs"]["hand"] == none["costs"]["hand"]  # it fits in the 4 hours a folder is paid anyway
    assert r["costs"]["machine"] - none["costs"]["machine"] == pytest.approx(16.98 / 200)  # an hour's pay more


def test_what_one_and_two_folders_cost_and_can_fold():
    dbmod.build()
    one, two = optimize.run()["staff"], optimize.run(config={"folders": 2})["staff"]
    assert one == {"folders": 1, "cost": pytest.approx(0.611, abs=0.001), "most_per_day": 1225, "needed": 1}  # 7 hours of 175
    assert two == {"folders": 2, "cost": pytest.approx(0.611 + 4 * 16.98 / 200, abs=0.001), "most_per_day": 2625, "needed": 2}


def test_what_it_costs_to_open_and_when_that_is_back():
    dbmod.build()
    s = optimize.run()["setup"]
    assert s["total"] == 6504 + 173_541 + 93_445 + 9760 + 10_544 + 4418 == 298_212  # the last one is the machine
    # ($1.10 - $0.4202) x 200 a day x 363 days = $49,353 a year. 298,212 / 4,113 a month
    assert s["payback_months"] == pytest.approx(72.5, rel=0.005)
    lean = s["lean"]
    assert lean["total"] == 3252 + 75_000 + 26_319 + 6741 + 5000 + 4418 == 120_730
    assert lean["payback_months"] == pytest.approx(29.4, rel=0.005)  # 120,730 / 4,113
    assert s["machine"]["vs"] == "buy" and s["machine"]["payback_days"] == pytest.approx(128, abs=1)


def test_setup_prices_from_before_2026_are_in_todays_dollars():
    dbmod.build()
    for key, usd, then in [("setup_buildout", 130_000, 252.594), ("setup_equipment", 70_000, 252.594),  # november 2018
                           ("setup_equipment_lean", 25_000, 320.302), ("setup_opening_inventory", 10_000, 319.785)]:  # april and march 2025
        assert cost._values({}, [key])[key] == round(usd * 337.196 / then)  # consumer prices then and in november 2026: fred's CPIAUCSL


def test_what_the_machine_costs_once_it_is_here():
    dbmod.build()
    listing, duty, freight, price = cost._values({}, ["machine_listing_price", "machine_duty_pct", "machine_freight", "machine_price"]).values()
    assert (listing, duty, freight) == (2590, 0.375, 857)
    assert price == round(listing * (1 + duty) + freight) == 4418


def test_the_volume_that_pays_the_rent_and_a_front_worker():
    dbmod.build()
    r = optimize.run()["cover"]
    assert (r["lease_per_day"], r["worker_per_day"]) == pytest.approx((107.50, 169.80), abs=0.005)  # 3252 x 12 / 363, 16.98 x 10 hours
    assert r["qty"] == 344
    below, there = (optimize.run(qty_per_day=q)["profit_per_day"] for q in (343, 344))
    assert below < 107.50 + 169.80 < there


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
    assert none["best"] == "machine" and none["break_even_qty"]["machine"] == pytest.approx(127, abs=1)
    assert shift["best"] == "buy" and shift["break_even_qty"]["machine"] == pytest.approx(215, abs=3)


def test_where_the_machine_stops_winning():
    dbmod.build()
    r = optimize.run()
    flips = r["flips"]
    assert (r["best"], r["runner_up"], flips["under_qty"]["to"]) == ("machine", "buy", "buy")
    # the frozen cost buys the operator 3.5792 hours a day: 1 of prep, 0.5 of setup, and folding 200 in the rest
    assert (flips["operator_hours"], flips["machine_rate_per_hr"], flips["under_qty"]["qty"]) == pytest.approx((3.5792, 96.19, 126.66), abs=0.005)
    for keeps, loses in [({"operator_min_shift_hours": 3.57}, {"operator_min_shift_hours": 3.58}),
                         ({"machine_rate_per_hr": 97}, {"machine_rate_per_hr": 96})]:
        assert (optimize.run(config=keeps)["best"], optimize.run(config=loses)["best"]) == ("machine", "buy")
    assert (optimize.run(qty_per_day=127)["best"], optimize.run(qty_per_day=126)["best"]) == ("machine", "buy")


def test_at_1000_a_day_the_runner_up_is_not_who_wins_under_the_flip_volume():
    dbmod.build()
    r = optimize.run(qty_per_day=1000)
    assert (r["best"], r["runner_up"]) == ("machine", "hand")
    assert r["flips"]["under_qty"] == {"qty": pytest.approx(126.66, abs=0.005), "to": "buy"}
