"""What the page says about the real data/assumptions.json and saved prices, unlike the other tests' made-up values.
If an assumption changes on purpose, change these with it."""
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import actions  # noqa: E402
import competitors  # noqa: E402
import cost  # noqa: E402
import db as dbmod  # noqa: E402
import optimize  # noqa: E402


def test_the_recipe_we_start_with_has_enough_pork_and_one_filled_up_with_seasoning_does_not():
    dbmod.build()
    pork, cabbage, other, least = cost._values({}, ["pork_g", "cabbage_g", "other_filling_g", "min_pork_share"]).values()
    assert least == 0.35 and pork / (pork + cabbage + other) == pytest.approx(8.5 / 22.15)  # 38%
    for grams, says in [({"pork_g": 6.4, "other_filling_g": 30}, 13), ({"pork_g": 7.31}, 34)]:  # 6.4 / 45.9 = 13.9%, 7.31 / 20.96 = 34.9%
        with pytest.raises(actions.ActionError, match=f"that filling is {says}% pork, and you allow 35% at least"):
            actions.act("change_recipe", "owner", "r", grams)
    assert actions.act("change_recipe", "owner", "r", {"pork_g": 7.4})["status"] == "applied"  # 7.4 / 21.05 = 35.2%


def test_what_price_shocks_do_to_each_plan():
    dbmod.build()
    food = optimize.run(shocks=dict.fromkeys(("pork", "flour", "cabbage"), 50))["costs"]
    every = optimize.run(shocks=dict.fromkeys(optimize.SHOCKS, 50))
    assert (food["machine"], food["buy"]) == pytest.approx((0.486, 0.625), abs=0.001)
    assert (every["costs"]["machine"], every["costs"]["buy"]) == pytest.approx((0.579, 0.636), abs=0.001)
    assert every["break_even_qty"]["machine"] == pytest.approx(170, abs=1)


def test_each_way_and_what_an_hour_of_prep_adds():
    dbmod.build()
    r, none = optimize.run(), optimize.run(config=dict.fromkeys(cost.PREP_KEYS[:3], 0))
    assert r["qty_per_day"] == 200 and r["best"] == "machine"
    assert (r["costs"]["hand"], r["costs"]["machine"], r["costs"]["buy"]) == pytest.approx((0.658, 0.441, 0.595), abs=0.001)
    assert (r["break_even_qty"]["hand"], r["break_even_qty"]["machine"]) == pytest.approx((226, 124), abs=1)
    assert r["costs"]["hand"] == none["costs"]["hand"]  # it fits in the 4 hours a folder is paid anyway
    assert r["costs"]["machine"] - none["costs"]["machine"] == pytest.approx(19.12 / 200)  # an hour's pay more
    for q, minutes in ((100, 40), (200, 60), (1000, 220)):  # 20 to clean up, and 20 of mixing for every 100
        assert optimize.run(qty_per_day=q)["breakdown"]["machine"]["prep"] * q == pytest.approx(19.12 * minutes / 60)


def test_what_one_of_ours_weighs():
    dbmod.build()
    v = cost._values({}, cost.BUY_KEYS)
    assert v["wrapper_g"] * (1 + v["dough_water_share"]) == pytest.approx((354 + 236) / 40, abs=0.001)  # the recipe's flour and water for 40
    assert cost.finished_g(v) == pytest.approx(36.9, abs=0.05)


def test_what_one_and_two_folders_cost_and_can_fold():
    dbmod.build()
    one, two = optimize.run()["staff"], optimize.run(config={"folders": 2})["staff"]
    assert one == {"folders": 1, "cost": pytest.approx(0.658, abs=0.001), "most_per_day": 847, "needed": 1}  # 7 h 40 of folding 175 an hour and 12 s of mixing each
    assert two == {"folders": 2, "cost": pytest.approx(0.658 + 4 * 19.12 / 200, abs=0.001), "most_per_day": 1731, "needed": 2}


def test_what_it_costs_to_open_and_when_that_is_back():
    dbmod.build()
    s = optimize.run()["setup"]
    assert s["total"] == 6504 + 173_541 + 93_445 + 9760 + 10_544 + 4418 == 298_212  # the last one is the machine
    lean = s["lean"]
    assert lean["total"] == 3252 + 75_000 + 26_319 + 6741 + 5000 + 4418 == 120_730
    assert s["payback_months"] is lean["payback_months"] is None  # ($1.51 - $0.4410) x 200 = $213.80 a day, under the 107.50 of rent + 191.20 for a worker
    # ($1.51 - $0.2342) x 1000 = $1,275.84 a day, 977 after both. x 363 days / 12 = $29,558 a month
    more = optimize.run(qty_per_day=1000)["setup"]
    assert (more["payback_months"], more["lean"]["payback_months"]) == pytest.approx((298_212 / 29_558, 120_730 / 29_558), rel=0.005)  # 10.1 and 4.1
    assert s["machine"]["vs"] == "buy" and s["machine"]["payback_days"] == pytest.approx(143, abs=1)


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


def test_the_menu_price_is_the_middle_price_of_the_other_shops():
    dbmod.build()
    r = competitors.run()
    assert (r["menu_price"], r["of"]) == (round(r["median_per_piece"], 2), 7) == (1.51, 7)  # 6 shops and us


def test_the_volume_that_pays_the_rent_and_a_front_worker():
    dbmod.build()
    r = optimize.run()["cover"]
    assert (r["lease_per_day"], r["worker_per_day"]) == pytest.approx((107.50, 191.20), abs=0.005)  # 3252 x 12 / 363, 19.12 x 10 hours
    assert r["qty"] == 264
    below, there = (optimize.run(qty_per_day=q)["profit_per_day"] for q in (263, 264))
    assert below < 107.50 + 191.20 < there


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
    assert (half["costs"]["mixed"] - half["costs"]["machine"]) * 200 == pytest.approx(19.12 * (4 - 1 - 100 / 4800))


def test_the_machine_loses_when_its_operator_is_paid_a_folders_shift():
    dbmod.build()
    none, shift = (optimize.run(config={"operator_min_shift_hours": h}) for h in (0, 4))
    assert none["qty_per_day"] == 200
    assert none["best"] == "machine" and none["break_even_qty"]["machine"] == pytest.approx(124, abs=1)
    assert shift["best"] == "buy" and shift["break_even_qty"]["machine"] == pytest.approx(234, abs=1)


@pytest.mark.parametrize("qty,by_minute,on_shift", [(50, "buy", "buy"), (200, "machine", "buy"), (1000, "machine", "machine")])
def test_the_best_plan_with_the_operator_paid_each_way(qty, by_minute, on_shift):
    dbmod.build()
    for toggle in (0, 4):
        assert optimize.run(qty_per_day=qty, config={"operator_min_shift_hours": toggle})["operator"] == {"by_minute": by_minute, "on_shift": on_shift, "shift_hours": 4}


def test_where_the_machine_stops_winning():
    dbmod.build()
    r = optimize.run()
    flips = r["flips"]
    assert (r["best"], r["runner_up"], flips["under_qty"]["to"]) == ("machine", "buy", "buy")
    # the frozen cost buys the operator 3.1562 hours a day: 1 of prep, 0.5 of setup, and folding 200 in the rest
    assert (flips["operator_hours"], flips["machine_rate_per_hr"], flips["under_qty"]["qty"]) == pytest.approx((3.1562, 120.76, 124.26), abs=0.005)
    for keeps, loses in [({"operator_min_shift_hours": 3.15}, {"operator_min_shift_hours": 3.16}),
                         ({"machine_rate_per_hr": 121}, {"machine_rate_per_hr": 120})]:
        assert (optimize.run(config=keeps)["best"], optimize.run(config=loses)["best"]) == ("machine", "buy")
    assert (optimize.run(qty_per_day=125)["best"], optimize.run(qty_per_day=124)["best"]) == ("machine", "buy")


def test_at_1000_a_day_the_runner_up_is_not_who_wins_under_the_flip_volume():
    dbmod.build()
    r = optimize.run(qty_per_day=1000)
    assert (r["best"], r["runner_up"]) == ("machine", "hand")
    assert r["flips"]["under_qty"] == {"qty": pytest.approx(124.26, abs=0.005), "to": "buy"}


def test_the_link_preview_says_the_answer_with_nothing_changed():
    dbmod.build()
    r = optimize.run()
    page = (Path(__file__).resolve().parents[2] / "frontend" / "index.html").read_text()
    assert r["best"] == "machine" and page.count(f"Cheapest plan: make with a machine. ${r['costs']['machine']:.2f} a dumpling, {r['margin']:.0%} margin.") == 2


def test_only_the_gas_price_is_from_los_angeles():
    dbmod.build()
    conn = dbmod.get_db()
    try:
        where = {s: source.rsplit(", ", 1)[1] for s, source in conn.execute("SELECT object_id, source FROM object_properties WHERE key = 'latest_price'")}
    finally:
        conn.close()
    assert where.pop(cost.GAS) == "los angeles" and set(where.values()) == {"national"}


def test_what_10_percent_bad_dumplings_do():
    dbmod.build()
    none, machine, hand = (optimize.run(config=c) for c in ({}, {"machine_scrap_pct": 0.1}, {"hand_scrap_pct": 0.1}))
    assert optimize.run(config={"hand_scrap_pct": 0, "machine_scrap_pct": 0}) == none  # the shop starts with none
    assert [round(none["break_even_qty"][w]) for w in ("machine", "hand")] == [124, 226] and round(none["costs"]["machine"], 2) == 0.44
    assert (machine["costs"]["machine"], machine["break_even_qty"]["machine"]) == (pytest.approx(0.4613, abs=1e-4), pytest.approx(130.8, abs=0.1))  # 222 made: food, folding and mixing for them all
    assert (hand["costs"]["hand"], hand["break_even_qty"]["hand"]) == (pytest.approx(0.6705, abs=1e-4), pytest.approx(232.5, abs=0.1))  # only more food: they fit in the shift
    for r, way in ((machine, "machine"), (hand, "hand")):  # only its own way moves
        assert {k: x for k, x in r["costs"].items() if k != way} == {k: x for k, x in none["costs"].items() if k != way}
