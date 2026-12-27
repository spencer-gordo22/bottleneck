import json
import math
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import cost  # noqa: E402
import optimize as opt  # noqa: E402
import scenario  # noqa: E402
from app import app  # noqa: E402
from cost import GRAMS_PER_LB as G, CostError, buy_cost, make_cost  # noqa: E402
from test_cost import MIXING, sandbox  # noqa: E402,F401  made-up prices; the autouse db fixture
from test_scenario import C  # noqa: E402  made-up values

NONE = dict.fromkeys(opt.SHOCKS, 0)
SHOP = {**C, "qty_per_day": 200, "menu_price_per_dumpling": 2}  # made-up
BAD = {"hand_scrap_pct": 0.05, "machine_scrap_pct": 0.1}


def best(qty=200, price=2, shocks=None, **changed):
    return opt.optimize({**C, **changed}, cost.load_prices(), qty, price, shocks)


@pytest.mark.parametrize("share,ways", [(0, ("hand", "machine")), (0.4, ("hand", "machine", "mixed"))])
@pytest.mark.parametrize("qty", [20, 100, 200, 400, 5000])
def test_ranking_and_costs_match_the_cost_model_with_no_shock(qty, share, ways):
    c = {**C, "hand_share": share}
    want = {"buy": buy_cost(c, qty)["per_dumpling"],
            **{w: make_cost({**c, "labor_mode": w}, qty)["per_dumpling"] for w in ways}}
    r = best(qty, hand_share=share)
    assert r["costs"] == pytest.approx({"mixed": None, **want})
    first, second, *_ = sorted(want, key=want.get)
    assert (r["best"], r["best_today"], r["runner_up"]) == (first, first, second)
    assert r["gap"] == pytest.approx({"usd": want[second] - want[first], "share": 1 - want[first] / want[second]})


def test_more_staff_folds_more_and_costs_more():
    # 100 an hour, 8 hours a day at most and an hour of prep between them: one folds 700 a day, two 1500
    # paid at least 4 hours each at 20 an hour, so at 200 a day one costs 80 and two 160
    c = {"min_shift_hours": 4, "prep_cleanup_minutes_per_day": 60}
    one, two = best(200, **c), best(200, **c, folders=2)
    assert one["staff"] == {"folders": 1, "cost": one["costs"]["hand"], "most_per_day": 700, "needed": 1}
    assert two["staff"] == {"folders": 2, "cost": two["costs"]["hand"], "most_per_day": 1500, "needed": 2}
    assert two["costs"]["hand"] - one["costs"]["hand"] == pytest.approx((160 - 80) / 200)
    assert {m: two["costs"][m] for m in ("buy", "machine")} == {m: one["costs"][m] for m in ("buy", "machine")}
    assert [best(q, **c)["staff"]["needed"] for q in (700, 701, 1501)] == [1, 2, 3]  # the cost pays for more past the most


@pytest.mark.parametrize("folders", [1, 2, 7])
@pytest.mark.parametrize("prep", [{"prep_cleanup_minutes_per_day": 6}, MIXING])
def test_the_most_a_day_is_where_the_cost_takes_one_folder_more(prep, folders):
    c = {"fold_rate_per_hr": 218, **prep, "folders": folders}
    most = best(**c)["staff"]["most_per_day"]
    assert [best(q, **c)["staff"]["needed"] for q in (most, most + 1)] == [folders, folders + 1]
    assert best(**c, max_shift_hours=0.01)["staff"]["most_per_day"] == 0  # prep takes the whole day


def test_money_at_the_menu_price():
    r = best(200, 2)
    c = r["costs"][r["best"]]
    assert r["keep_per_dumpling"] == pytest.approx(2 - c) and r["margin"] == pytest.approx((2 - c) / 2)
    assert r["profit_per_day"] == pytest.approx((2 - c) * 200)
    assert r["profit_per_year"] == pytest.approx((2 - c) * 200 * C["open_days_per_year"])
    assert best(200, 0.01)["profit_per_day"] < 0  # sold under cost is a loss, not an error


# made-up: opening costs 9000. the filling weighs something but costs nothing, so there's no food or gas to add up. 200 a day:
#   frozen      0.50 each, 100 a day
#   by hand     2 hours x 20 + 50 of rent = 90, 0.45 each
#   by machine  0.4 hours x 20 + 10 of machine + 50 of rent = 68, 0.34 each
OPENING = {"setup_lease_deposit": 1000, "setup_buildout": 5000, "setup_equipment": 2000, "setup_permits": 400, "setup_opening_inventory": 600}
LEAN = {"setup_lease_deposit": 500, "setup_buildout": 2000, "setup_equipment": 1000, "setup_permits": 300, "setup_opening_inventory": 200}  # 4000
# the payback is after 100 a month of rent, 12 on each of the 100 days open, and a worker at 20 for the one hour: 32 a day
OPEN = {**OPENING, **{f"{k}_lean": x for k, x in LEAN.items()}, "shop_lease_per_month": 100, "orders_per_hour": [5],
        "pork_g": 0, "cabbage_g": 0, "wrapper_g": 0, "other_filling_g": 40, "other_filling_usd_per_lb": 0, "delivery_miles": 0}


def test_setup_cost_and_when_it_pays_back_worked_out_by_hand():
    # sold at 1: 0.66 x 200 = 132 a day. 100 after rent and the worker, 10,000 in 100 days. the machine's 1000 makes it 10,000 to open
    assert best(price=1, **OPEN)["setup"] == {
        "items": {**OPENING, "machine_price": 1000}, "total": 10_000, "payback_months": pytest.approx(12),
        "lean": {"items": {**LEAN, "machine_price": 1000}, "total": 5000, "payback_months": pytest.approx(6)},
        "machine": {"vs": "hand", "saves_per_day": pytest.approx(90 - 68), "payback_days": pytest.approx(1000 / 22)}}
    # frozen at 0.40 is the next best: 80 a day
    machine = best(price=1, **OPEN, buy_case_price=40)["setup"]["machine"]
    assert machine == {"vs": "buy", "saves_per_day": pytest.approx(80 - 68), "payback_days": pytest.approx(1000 / 12)}
    assert best(price=1, **OPEN, buy_case_price=40, buy_case_price_date="2025-10")["setup"]["machine"]["vs"] == "hand"  # no cost for frozen


def test_setup_without_the_machine_and_when_nothing_pays_back():
    # a 100,000 machine is 1000 a day: by hand wins, 0.55 x 200 - 32 = 78 a day, 7800 a year on 9000
    r = best(price=1, **OPEN, machine_price=100_000)
    assert r["best"] == "hand" and r["setup"] == {
        "items": OPENING, "total": 9000, "payback_months": pytest.approx(9000 / 7800 * 12),
        "lean": {"items": LEAN, "total": 4000, "payback_months": pytest.approx(4000 / 7800 * 12)},
        "machine": {"vs": "hand", "saves_per_day": pytest.approx(90 - 1058), "payback_days": None}}
    loses = best(price=0.3, **OPEN)["setup"]  # 0.04 under what it costs
    assert loses["payback_months"] is None
    free = best(price=1, **{**OPEN, **dict.fromkeys(OPENING, 0), "machine_price": 0})["setup"]
    assert (free["total"], free["payback_months"], free["machine"]["payback_days"]) == (0, 0, 0)


@pytest.mark.parametrize("change", [
    {"qty": 1000}, {"price": 2}, {"folders": 3}, {"open_days_per_year": 200}, {"shocks": {"rent_energy": 20}}, {"hand_share": 0.8},
], ids=lambda change: next(iter(change)))
def test_everything_you_can_try_moves_the_payback(change):
    shop = {**OPEN, "qty": 900, "price": 1, "min_shift_hours": 8, "machine_rate_per_hr": 50}  # by hand is best, by both when split like SLOW
    was, now = best(**shop)["setup"], best(**{**shop, **change})["setup"]
    assert was["payback_months"] != pytest.approx(now["payback_months"])


def test_more_steamers_in_the_setup_worked_out_by_hand():
    # as above with two more steamers, 300 each and 7 a day each to run: 100 - 14 = 86 a day, 8600 a year
    r = best(price=1, **OPEN, steamers=3)["setup"]
    assert r == {
        "items": {**OPENING, "machine_price": 1000, "steamer_price": 600}, "total": 10_600, "payback_months": pytest.approx(10_600 / 8600 * 12),
        "lean": {"items": {**LEAN, "machine_price": 1000, "steamer_price": 600}, "total": 5600, "payback_months": pytest.approx(5600 / 8600 * 12)},
        "machine": pytest.approx(best(price=1, **OPEN)["setup"]["machine"])}
    frozen = best(price=1, **OPEN, steamers=2, buy_case_price=10)
    assert frozen["best"] == "buy" and frozen["setup"]["items"] == {**OPENING, "steamer_price": 300}
    dear = best(price=1, **OPEN, steamers=3, steamer_price=1e6)
    assert dear["costs"] == best(price=1, **OPEN, steamers=3)["costs"]  # only in the setup
    assert best(**OPEN, steamer_price=None)["setup"] is None


@pytest.mark.parametrize("shocks", [None, {"rent_energy": 50}, {"pork": 50, "fuel": -20, "rent_energy": 100}])
@pytest.mark.parametrize("qty,shop", [
    (50, {}), (200, {}), (1000, {}), (900, {"machine_rate_per_hr": 50, "min_shift_hours": 8, "hand_share": 0.8}),  # each way wins one but by hand
    (1000, {"machine_price": 1e6}), (200, {"buy_case_price_date": "2025-10"}),  # by hand, and no cost for frozen
])
@pytest.mark.parametrize("steamers", [2, 3])
def test_more_steamers_cost_every_plan_the_same_and_move_no_choice(steamers, qty, shop, shocks):
    one, more = best(qty, shocks=shocks, **shop), best(qty, shocks=shocks, **shop, steamers=steamers)
    energy = (steamers - 1) * 7
    now = energy * (1 + (shocks or {}).get("rent_energy", 0) / 100)
    assert one["profit_per_day"] - more["profit_per_day"] == pytest.approx(now)
    for of, a_day in (("breakdown", now), ("breakdown_today", energy)):
        assert [m for m in opt.METHODS if one[of][m] is None] == [m for m in opt.METHODS if more[of][m] is None]
        for m in filter(one[of].get, opt.METHODS):
            assert more[of][m] == pytest.approx({**one[of][m], "rent_energy": one[of][m].get("rent_energy", 0) + a_day / qty})
    assert {m: sum(parts.values()) for m, parts in more["breakdown"].items() if parts} == pytest.approx({m: x for m, x in more["costs"].items() if x is not None})
    for same in ("best", "best_today", "runner_up", "headroom_pct", "full_hit_week"):
        assert more[same] == one[same]
    assert more["gap"]["usd"] == pytest.approx(one["gap"]["usd"]) and more["break_even_qty"] == pytest.approx(one["break_even_qty"])
    under, was = more["flips"].pop("under_qty"), one["flips"].pop("under_qty")
    assert more["flips"] == pytest.approx(one["flips"]) and (under and under["to"]) == (was and was["to"])
    assert (under and under["qty"]) == pytest.approx(was and was["qty"])


def test_setup_costs_move_nothing_else():
    r, dear = best(**OPEN), best(**{**OPEN, **dict.fromkeys(OPENING, 1e6)})
    rent = best(**{**OPEN, "shop_lease_per_month": 1e6})  # paid either way: only what covers it and the payback move
    assert {k for k in r if r[k] != rent[k]} == {"cover", "setup"} and rent["setup"]["machine"] == r["setup"]["machine"]
    blank, half = best(**{**OPEN, "setup_permits": None}), best(**{**OPEN, "setup_permits_lean": None})
    assert blank.pop("setup") is half.pop("setup") is None and dear.pop("setup")["total"] == 5_001_000 and r.pop("setup")
    assert r == dear == blank == half
    for bad in (-1, True, "5", math.inf):
        with pytest.raises(CostError, match="setup_permits must be a number from 0 to 1,000,000,000"):
            best(**{**OPEN, "setup_permits": bad})


# made-up: 1000 a month is 120 on each of the 100 days open, and a worker at 20 for the 3 hours open 60. OPEN sold at 1 earns
#   by machine  0.96 each, minus 60 a day
#   by hand     0.80 each, minus 50. paid a longer shift: 1 each, minus that shift, until folding fills it
FRONT = {**OPEN, "shop_lease_per_month": 1000, "orders_per_hour": [3, 0, 5]}
BY_HAND = {**FRONT, "machine_price": 1e6, "buy_case_price": 200}


@pytest.mark.parametrize("shop,price,qty", [
    (FRONT, 1, 250),  # 0.96 x 250 - 60 = 180
    ({**FRONT, "steamers": 2}, 1, 258),  # 7 a day more: 257.3
    ({**FRONT, "shop_lease_per_month": 1001}, 1, 251),  # 250.1
    ({**FRONT, "buy_case_price_date": "2025-10"}, 1, 250),  # no cost for frozen
    ({**FRONT, "buy_case_price": 10}, 1, 200),  # frozen at 0.10: 0.90 x 200
    ({**BY_HAND, "min_shift_hours": 4}, 1, 310),  # before the bend at 400: 310 - 80 - 50. 288 if the shift weren't paid in full
    ({**BY_HAND, "min_shift_hours": 7.5, "shop_lease_per_month": 13_000 / 3}, 1, 788),  # 520 + 60 a day, between a full shift at 750 and a 2nd folder over 800
    ({**FRONT, "shop_lease_per_month": 0, "wage_hr": 0, "rent_energy_per_day": 0, "machine_price": 0}, 1, 1),
    ({**FRONT, **MIXING}, 1, 303),  # mixing 24 minutes for every 60 is 2 / 15 each, and the cleanup 10 a day: 302.4
    (FRONT, 0.065, 9600),  # 0.025 x 9600 - 60
    (FRONT, 0.063, None),  # 10,435
    (FRONT, 0.03, None),  # each one loses money
])
def test_the_volume_that_pays_the_lease_and_a_front_worker(shop, price, qty):
    r = best(price=price, **shop)["cover"]
    need = r["lease_per_day"] + r["worker_per_day"]
    assert r["qty"] == qty and r["lease_per_day"] == pytest.approx(shop["shop_lease_per_month"] * 12 / 100)
    assert r["worker_per_day"] == 3 * shop.get("wage_hr", 20)
    if qty:
        assert best(qty, price, **shop)["profit_per_day"] >= need - 1e-9
    if qty != 1:  # one fewer doesn't, nor does the most we look at
        assert best((qty or 10_001) - 1, price, **shop)["profit_per_day"] < need


def test_the_first_volume_that_covers_it_counts_though_one_more_folder_undoes_it():
    shop = {**BY_HAND, "min_shift_hours": 7.5, "shop_lease_per_month": 13_000 / 3}
    assert best(801, 1, **shop)["profit_per_day"] < 580 <= best(788, 1, **shop)["profit_per_day"]


@pytest.mark.parametrize("blank", [{"shop_lease_per_month": None}, {"orders_per_hour": None}, {"orders_per_hour": []}])
def test_no_volume_to_cover_when_the_lease_or_the_hours_are_blank(blank):
    r, full = best(**{**FRONT, **blank}), best(**FRONT)
    for opening, known in ((r["setup"], full["setup"]), (r["setup"]["lean"], full["setup"]["lean"])):
        assert opening.pop("payback_months") is None and known.pop("payback_months")  # not without what comes off the profit
    assert r.pop("cover") is None and full.pop("cover") and r == full  # it moves nothing else


@pytest.mark.parametrize("qty,price,left", [
    (1000, 1, 720),  # 0.96 x 1000 - 60, minus the 180 of rent and worker
    (251, 1, 0.96),
    (250, 1, None),  # just covers them: nothing left
    (249, 1, None),
    (20, 1, None),  # frozen is best, at 0.50: earns 10
    (200, 0.3, None),  # sold under what it costs
])
def test_the_shop_pays_back_only_from_what_is_left_after_rent_and_a_front_worker(qty, price, left):
    r = best(qty, price, **FRONT)
    s, total = r["setup"], {"machine": 10_000, "buy": 9000}[r["best"]]
    assert s["total"] == total and s["lean"]["total"] == total - 5000
    months = [x["payback_months"] for x in (s, s["lean"])]
    assert months == ([None, None] if left is None else pytest.approx([x / (left * 100 / 12) for x in (total, total - 5000)]))


def test_shocked_costs_are_the_scenario_once_it_has_fully_hit():
    pct = {"pork": 50, "flour": 20, "cabbage": -10, "seasoning": 40, "fuel": 100, "rent_energy": 30}
    r = best(shocks=pct)
    stock = {"inventory_cabbage_lbs": 0}  # C holds 20 weeks of cabbage, past the scenario's 16
    s = {"pork": 0.5, "flour": 0.2, "cabbage": -0.1, "seasoning": 0.4, "gas": 1, "rent_energy": 0.3}
    for w in ("hand", "machine"):
        run = scenario.run(s, 200, {**C, **stock, "labor_mode": w})
        assert r["costs"][w] == pytest.approx(run["weeks"][15]["make_per_dumpling"])
        assert r["costs"]["buy"] == pytest.approx(run["weeks"][15]["buy_per_dumpling"])
        assert r["break_even_qty"][w] == pytest.approx(run["break_even_qty"]["after"])


# made-up: the minimum shift is full at 300 a day by hand and at 200 by machine
SHIFTS = {"min_shift_hours": 3, "operator_min_shift_hours": 0.5, "machine_setup_clean_hours_per_day": 0.1,
          "machine_maintenance_pct_per_year": 0.1}


@pytest.mark.parametrize("qty", [50, 250, 5000])
@pytest.mark.parametrize("shocks", [None, dict.fromkeys(opt.SHOCKS, 50),
                                    {"pork": 50, "flour": 20, "cabbage": -10, "seasoning": 40, "fuel": 100, "rent_energy": 30}])
def test_the_parts_add_up_to_each_cost(qty, shocks):
    shop = {**SHIFTS, "hand_share": 0.4, **MIXING}
    r, today = best(qty, shocks=shocks, **shop), best(qty, **shop)
    assert {m: sum(parts.values()) for m, parts in r["breakdown"].items()} == pytest.approx(r["costs"])
    assert r["breakdown_today"] == today["breakdown_today"] == today["breakdown"]


def test_the_parts_match_a_hand_calculation():
    # 10 g of each: pork 4, the rest 1 a pound, 10% waste. pork +50% is 6, and the supplier passes on half the rise
    food = {"pork": 60 / G * 1.1, "flour": 10 / G * 1.1, "cabbage": 10 / G * 1.1, "seasoning": 10 / G * 1.1}
    r = best(100, shocks={"pork": 50}, machine_setup_clean_hours_per_day=1, machine_maintenance_pct_per_year=0.1,
             prep_cleanup_minutes_per_day=10, dough_mix_minutes=6, filling_mix_minutes=4, mix_batch_dumplings=50, min_shift_hours=2)
    gas = 4 * 10 / 20 / 500  # one run a week, over 500 dumplings
    assert r["breakdown"]["hand"] == pytest.approx({  # 2 hours are paid: half an hour of prep (2 mixes and the cleanup), the rest is folding
        **food, "folding": 20 * 1.5 / 100, "prep": 20 * 0.5 / 100, "rent_energy": 50 / 100, "delivery": gas})
    assert r["breakdown"]["machine"] == pytest.approx({
        **food, "folding": 20 * (1 + 100 / 500) / 100, "prep": 20 * 0.5 / 100, "rent_energy": 50 / 100, "delivery": gas,
        "machine": (1000 / 100 + 1000 * 0.1 / 100) / 100})
    case = 50 / 100 + 0.5 * 15 / G  # pork went up 1 and cabbage 0.5 a pound since the case was priced
    assert r["breakdown"]["buy"] == pytest.approx({"food": (70 + 0.5 * 20) / G, "supplier": case - 70 / G, "delivery": 2 * gas})


@pytest.mark.parametrize("shock,make,buy", [
    ("pork", "pork", {"food"}), ("flour", "flour", {"food"}), ("cabbage", "cabbage", {"food"}), ("seasoning", "seasoning", {"food"}),
    ("fuel", "delivery", {"delivery"}), ("rent_energy", "rent_energy", set()),
])
def test_each_shock_moves_only_its_own_parts(shock, make, buy):
    r = best(shocks={shock: 50}, **SHIFTS, hand_share=0.4)
    up, now = r["breakdown"], r["breakdown_today"]
    assert {m: {k for k in up[m] if up[m][k] != now[m][k]} for m in up} == {
        "buy": buy, "hand": {make}, "machine": {make}, "mixed": {make}}
    assert up["hand"][make] == up["machine"][make] == up["mixed"][make] == pytest.approx(1.5 * now["hand"][make])


@pytest.mark.parametrize("qty", [50, 200, 3000])
def test_rent_moves_only_the_making_side(qty):
    now, up = best(qty), best(qty, shocks={"rent_energy": 50})
    rise = 0.5 * C["rent_energy_per_day"] / qty
    assert rise > 0
    for w in ("hand", "machine"):
        assert up["costs"][w] - now["costs"][w] == pytest.approx(rise)
        assert up["break_even_qty"][w] > now["break_even_qty"][w]
    assert up["costs"]["buy"] == now["costs"]["buy"]


def test_rent_can_change_the_best_plan():
    q = best()["break_even_qty"]["machine"] + 5
    assert (best(q)["best"], best(q, shocks={"rent_energy": 50})["best"]) == ("machine", "buy")


def test_headroom_is_the_first_step_where_the_best_plan_changes():
    # the machine only just beats buying today. every price up x% costs making more than buying (passthrough 0.5, and
    # buying pays no rent), so buying wins once x eats the gap
    q = math.ceil(best()["break_even_qty"]["machine"]) + 5
    r = best(q)
    assert r["best"] == "machine" and r["headroom_pct"] > 0 and r["headroom_pct"] % 5 == 0
    after = best(q, shocks=dict.fromkeys(opt.SHOCKS, r["headroom_pct"]))
    before = best(q, shocks=dict.fromkeys(opt.SHOCKS, r["headroom_pct"] - 5))
    assert (after["best"], after["best_today"], before["best"]) == ("buy", "machine", "machine")
    assert best(q, shocks={"pork": 100})["headroom_pct"] == r["headroom_pct"]  # measured from today, not from the sliders


def test_headroom_can_be_a_drop_or_never():
    q = math.floor(best()["break_even_qty"]["machine"]) - 5
    r = best(q)
    assert r["best"] == "buy" and r["headroom_pct"] < 0  # buying wins today; only a drop brings the machine in
    assert best(q, shocks=dict.fromkeys(opt.SHOCKS, r["headroom_pct"]))["best"] == "machine"
    assert best(20)["best"] == "buy" and best(20)["headroom_pct"] is None


def test_headroom_moves_fuel_too():
    # full passthrough and no waste or rent: the ingredients cost both sides the same, so only fuel can change the best plan.
    # buying has twice the deliveries, so dearer fuel brings the machine in. a paid shift keeps folding by hand out of it
    c = {"passthrough_pct": 1, "waste_pct": 0, "rent_energy_per_day": 0, "min_shift_hours": 4}
    q = best(**c)["break_even_qty"]["machine"] - 0.5
    r = best(q, **c)
    assert r["best"] == "buy" and r["headroom_pct"] > 0
    assert best(q, shocks={"fuel": r["headroom_pct"]}, **c)["best"] == "machine"


FOODS = {"pork": "pork_g", "flour": "wrapper_g", "cabbage": "cabbage_g", "seasoning": "other_filling_g"}


@pytest.mark.parametrize("food", FOODS)
def test_headroom_moves_every_food(food):
    # nothing passed on, no rent and one food in it: only that food getting dearer can bring buying in, as dearer fuel
    # costs it more. a paid shift keeps folding by hand out of it, and 10 g of ours is half a frozen one
    c = {"passthrough_pct": 0, "rent_energy_per_day": 0, "min_shift_hours": 4, "buy_dumpling_g": 20, **{g: 0 for f, g in FOODS.items() if f != food}}
    q = best(**c)["break_even_qty"]["machine"] + 0.5
    r = best(q, **c)
    assert r["best"] == "machine" and r["headroom_pct"] > 0
    assert best(q, shocks={food: r["headroom_pct"]}, **c)["best"] == "buy"


def test_headroom_looks_from_minus_50_to_200():
    assert sorted(opt.SWEEP) == [x for x in range(-50, 201, 5) if x]


def test_hand_break_even_counts_the_whole_shift():
    be = best(min_shift_hours=4)["break_even_qty"]["hand"]  # a shift folds 400
    assert be < 400
    r = best(be, min_shift_hours=4)
    assert r["costs"]["hand"] == pytest.approx(r["costs"]["buy"])
    be = best(min_shift_hours=3)["break_even_qty"]["hand"]  # past a shift of 300
    assert be > 300 and best(be, min_shift_hours=3)["costs"]["hand"] == pytest.approx(best(be, min_shift_hours=3)["costs"]["buy"])


@pytest.mark.parametrize("changed", [
    {"buy_case_price": 38}, {"buy_case_price": 36, "prep_cleanup_minutes_per_day": 60}, {"buy_case_price": 42, "min_shift_hours": 10},
    {"rent_energy_per_day": 0, "buy_case_price": 25, "buy_deliveries_per_week": 800},  # by hand wins up to 2 folders
])
def test_hand_break_even_with_several_folders_is_the_first_place_the_costs_meet(changed):
    c = {"min_shift_hours": 8, **changed}
    gap = lambda q: (lambda costs: costs["hand"] - costs["buy"])(best(q, **c)["costs"])  # noqa: E731
    be = best(**c)["break_even_qty"]["hand"]
    assert be > 800 and gap(be * (1 - 1e-6)) * gap(be * (1 + 1e-6)) < 0
    assert all(gap(be * i / 100) * gap(1) > 0 for i in range(1, 100))


@pytest.mark.parametrize("way", cost.LABOR_KEYS)
@pytest.mark.parametrize("changed", [
    {}, {"min_shift_hours": 4, "operator_min_shift_hours": 3}, {"min_shift_hours": 8, "buy_case_price": 60}, {"min_shift_hours": 7, "buy_case_price": 80, "folders": 2},
    {"min_shift_hours": 4, "buy_case_price": 60, **BAD}, {"buy_case_price": 20},  # never
])
def test_break_evens_with_mixing_match_trying_every_volume(way, changed):
    c, prices = {**C, **MIXING, "hand_share": 0.4, **changed, "labor_mode": way}, cost.load_prices()
    first = next((q for q in range(1, 5000) if make_cost(c, q, prices)["per_dumpling"] < buy_cost(c, q, prices)["per_dumpling"]), None)
    be = scenario.run({}, 200, c)["break_even_qty"]["before"]
    assert (be is None) == (first is None) == (changed == {"buy_case_price": 20}) and (first is None or first - 1 <= be <= first)
    if way != "mixed":
        assert best(**{**c, "hand_share": 0})["break_even_qty"][way] == be


def test_machine_break_even_counts_the_operators_whole_shift():
    be = best()["break_even_qty"]["machine"]
    late = best(operator_min_shift_hours=0.1)["break_even_qty"]["machine"]  # a shift folds 50
    early = best(operator_min_shift_hours=4)["break_even_qty"]["machine"]  # a shift folds 2000
    assert late == pytest.approx(be) and be > 50  # the shift is already full there
    assert be < early < 2000
    r = best(early, operator_min_shift_hours=4)
    assert r["costs"]["machine"] == pytest.approx(r["costs"]["buy"])


def around(x):
    return x * (1 - 1e-6), x * (1 + 1e-6)


@pytest.mark.parametrize("qty,shocks,changed,flips_to", [
    (200, None, {}, "buy"),
    (1000, None, {}, "hand"),
    (400, {"pork": 50, "rent_energy": 40}, {"min_shift_hours": 8}, "buy"),  # at the shocked prices
    (1000, None, {"prep_cleanup_minutes_per_day": 60, "machine_setup_clean_hours_per_day": 0.5}, "hand"),
    (1000, None, {"operator_min_shift_hours": 3}, "hand"),  # paid longer than it takes to fold
    (1000, None, {**MIXING, "buy_case_price": 100}, "hand"), (300, None, {**MIXING, "buy_case_price": 100, "operator_min_shift_hours": 4}, "hand"),
    (200, None, {"buy_case_price_date": "2025-10"}, "hand"),  # buying's cost is blank
    (200, None, {"hand_share": 0.3}, "buy"),  # mixing would be third
])
def test_the_machine_loses_at_its_flip_points(qty, shocks, changed, flips_to):
    r = best(qty, shocks=shocks, **changed)
    assert (r["best"], r["runner_up"]) == ("machine", flips_to)
    under, over = around(r["flips"]["operator_hours"])
    assert under > cost.machine_hours({**C, **changed}, qty)  # more than they're paid now
    assert [best(qty, shocks=shocks, **{**changed, "operator_min_shift_hours": h})["best"] for h in (under, over)] == ["machine", flips_to]
    slower, faster = around(r["flips"]["machine_rate_per_hr"])
    assert faster < C["machine_rate_per_hr"]
    assert [best(qty, shocks=shocks, **{**changed, "machine_rate_per_hr": x})["best"] for x in (slower, faster)] == [flips_to, "machine"]


# made-up: a machine half as fast as a folder, and folders paid whole days of 8 hours. 900 a day:
#   by hand     9 hours, so two of them: 16 x 20 = 320
#   by machine  18 hours x 20 + 10 of machine = 370
#   mixed       720 by hand in one 8 hour day, 180 by machine in 3.6 hours: 11.6 x 20 + 10 = 242
# the rest of making comes to 0.226 a dumpling, so that's 0.581, 0.637 and 0.495. frozen is 0.517
SLOW = {"machine_rate_per_hr": 50, "min_shift_hours": 8, "hand_share": 0.8}


def test_making_with_both_is_the_best_plan_when_it_costs_less():
    r = best(900, **SLOW)
    assert r["costs"] == pytest.approx({"hand": 0.581, "machine": 0.637, "mixed": 0.495, "buy": 0.517}, abs=0.001)
    assert (r["costs"]["hand"] - r["costs"]["mixed"]) * 900 == pytest.approx(320 - 242)
    assert (r["best"], r["best_today"], r["runner_up"]) == ("mixed", "mixed", "buy")
    assert set(r["breakdown"]["mixed"]) == set(r["breakdown"]["machine"]) and set(r["break_even_qty"]) == {"hand", "machine"}
    assert (r["flips"]["operator_hours"], r["flips"]["machine_rate_per_hr"]) == (None, None)
    pct = r["headroom_pct"]  # dearer rent is all ours, so frozen gets ahead
    assert [best(900, shocks=dict.fromkeys(opt.SHOCKS, x), **SLOW)["best"] for x in (pct - 5, pct)] == ["mixed", "buy"]


@pytest.mark.parametrize("qty,shocks,shop,by_minute,on_shift", [
    (200, None, {"min_shift_hours": 4}, "machine", "buy"),
    (1000, None, {"min_shift_hours": 4}, "machine", "machine"),
    (20, None, {"min_shift_hours": 4}, "buy", "buy"),
    (200, {"rent_energy": 50}, {"min_shift_hours": 4}, "buy", "buy"),  # at the shocked prices
    (200, None, {"min_shift_hours": 4, "buy_case_price": 100}, "machine", "hand"),
    (200, None, {"buy_case_price": 1000, "machine_price": 1e6, "min_shift_hours": 1}, "hand", "hand"),
    (900, None, SLOW, "mixed", "buy"),
    (900, None, {**SLOW, "buy_case_price": 100}, "mixed", "hand"),
])
def test_the_best_plan_with_the_operator_paid_by_the_minute_and_a_folders_shift(qty, shocks, shop, by_minute, on_shift):
    shift = shop["min_shift_hours"]
    for toggle in (0, shift, 0.3):  # it says both, whichever the plan was asked with
        assert best(qty, shocks=shocks, **shop, operator_min_shift_hours=toggle)["operator"] == {"by_minute": by_minute, "on_shift": on_shift, "shift_hours": shift}
    assert [best(qty, shocks=shocks, **shop, operator_min_shift_hours=h)["best"] for h in (0, shift)] == [by_minute, on_shift]


@pytest.mark.parametrize("share", [0, 1])
@pytest.mark.parametrize("qty", [50, 900])
def test_none_or_all_by_hand_is_no_mix(share, qty):
    r = best(qty, **{**SLOW, "hand_share": share})
    assert r["costs"]["mixed"] is r["breakdown"]["mixed"] is r["breakdown_today"]["mixed"] is None
    assert "mixed" not in (r["best"], r["runner_up"]) and r == best(qty, **{**SLOW, "hand_share": 0})


@pytest.mark.parametrize("share", [0.01, 0.3, 0.5, 0.9, 0.99])
@pytest.mark.parametrize("changed", [{}, {"min_shift_hours": 8, "prep_cleanup_minutes_per_day": 60}, {"machine_rate_per_hr": 101, "min_shift_hours": 8},
                                     {"operator_min_shift_hours": 4, "min_shift_hours": 4}])
def test_mixing_never_beats_a_machine_that_folds_faster_than_a_person(share, changed):
    # each dumpling moved to a folder takes longer, and the operator, setup and machine are paid all the same
    for qty in (10, 200, 790, 810, 1700, 5000):
        r = best(qty, **changed, hand_share=share)
        assert r["costs"]["mixed"] > r["costs"]["machine"] and "mixed" not in (r["best"], r["best_today"])


def test_mixing_second_to_the_machine_gives_no_operator_hours_or_speed():
    r = best(1000, hand_share=0.1)
    assert (r["best"], r["runner_up"]) == ("machine", "mixed")
    assert (r["flips"]["operator_hours"], r["flips"]["machine_rate_per_hr"], r["flips"]["under_qty"]["to"]) == (None, None, "buy")


def test_only_the_machine_has_an_operator_and_a_speed_to_flip_on():
    r = best(20)
    assert r["best"] == "buy" and (r["flips"]["operator_hours"], r["flips"]["machine_rate_per_hr"]) == (None, None)
    r = best(1000, machine_price=1e6)
    assert r["best"] == "hand" and (r["flips"]["operator_hours"], r["flips"]["machine_rate_per_hr"]) == (None, None)
    free = best(200, wage_hr=0, machine_price=0, min_shift_hours=8, rent_energy_per_day=0)  # nothing to pay by the hour
    assert (free["flips"]["operator_hours"], free["flips"]["machine_rate_per_hr"]) == (None, None)


@pytest.mark.parametrize("changed", [
    {}, {"min_shift_hours": 3}, {"min_shift_hours": 8, "operator_min_shift_hours": 2}, {"operator_min_shift_hours": 1.5},
    {"rent_energy_per_day": 0}, {"rent_energy_per_day": 0, "min_shift_hours": 2}, {"machine_price": 9000},
    {"buy_case_price_date": "2025-10", "min_shift_hours": 3}, {"machine_price": 9000, "rent_energy_per_day": 0, "min_shift_hours": 1},
    {"min_shift_hours": 8, "machine_price": 1e6}, {"min_shift_hours": 7, "machine_price": 1e5, "buy_case_price": 25},  # a folder more every 800
    SLOW, {**SLOW, "hand_share": 0.5, "operator_min_shift_hours": 2}, {**SLOW, "buy_case_price": 100, "machine_price": 100},
    MIXING, {**MIXING, "min_shift_hours": 7, "buy_case_price": 70, "machine_price": 1e5}, {**MIXING, **SLOW, "buy_case_price": 70}, {**SLOW, **BAD},
])
@pytest.mark.parametrize("qty", [0.5, 1, 30, 200, 450, 1000, 5000])
def test_the_flip_volume_is_the_nearest_one_below(qty, changed):
    r = best(qty, **changed)
    flip = r["flips"]["under_qty"]
    steps = [qty * (1 - i / 20) for i in range(1, 20)]
    if flip is None:
        assert {best(x, **changed)["best"] for x in steps if x >= 1} <= {r["best"]}
    else:
        assert 1 <= flip["qty"] <= qty and flip["to"] != r["best"]
        under, over = around(flip["qty"])
        assert (best(under, **changed)["best"], best(over, **changed)["best"]) == (flip["to"], r["best"])
        assert {best(x, **changed)["best"] for x in steps if x > flip["qty"]} <= {r["best"]}


def test_bad_dumplings_are_in_every_cost_that_is_shown():
    shop = {**MIXING, **BAD, "hand_share": 0.4, "learning_rate": 0.2, "first_batch": 500}
    for shocks in (None, {"pork": 50, "fuel": 20, "rent_energy": 30}):
        r = best(shocks=shocks, **shop)
        assert {m: sum(parts.values()) for m, parts in r["breakdown"].items()} == pytest.approx(r["costs"])
    # 200 sold is 222 made: more food and work each, the same rent, trips and machine a day
    one = best(**{**shop, "machine_scrap_pct": 0.1})["breakdown"]["machine"]
    sold, made = (best(q, **{**shop, "machine_scrap_pct": 0})["breakdown"]["machine"] for q in (200, 200 / 0.9))
    assert one == pytest.approx({k: sold[k] if k in ("rent_energy", "delivery", "machine") else made[k] / 0.9 for k in sold})
    now = best(**shop)["costs"]
    for way in cost.LABOR_KEYS:
        c = {**C, **shop, "labor_mode": way}
        week = scenario.run({}, 200, c)["weeks"][0]["make_per_dumpling"]
        assert now[way] == pytest.approx(week) == pytest.approx(make_cost(c, 200)["per_dumpling"])


def test_the_operator_and_speed_that_flip_it_count_the_machines_bad_dumplings():
    r = best(1000, machine_scrap_pct=0.1)
    (short, long), (slow, fast) = around(r["flips"]["operator_hours"]), around(r["flips"]["machine_rate_per_hr"])
    assert [best(1000, machine_scrap_pct=0.1, operator_min_shift_hours=h)["best"] for h in (short, long)] == ["machine", r["runner_up"]]
    assert [best(1000, machine_scrap_pct=0.1, machine_rate_per_hr=x)["best"] for x in (slow, fast)] == [r["runner_up"], "machine"]


def test_unpaid_work_has_no_hours_or_speed_that_flip_it():
    r = best(1000, wage_hr=0, hand_scrap_pct=0.5, machine_price=1)
    assert r["best"] == "machine" and (r["flips"]["operator_hours"], r["flips"]["machine_rate_per_hr"]) == (None, None)


def test_the_flip_volume_is_at_the_shocked_prices():
    pork = {"pork": 50}
    flip = best(450, shocks=pork)["flips"]["under_qty"]
    assert flip["qty"] > best(450)["flips"]["under_qty"]["qty"]  # buying makes sense for longer
    under, over = around(flip["qty"])
    assert [best(q, shocks=pork)["best"] for q in (under, over)] == [flip["to"], "machine"]


def test_the_flip_volume_names_the_plan_that_wins_there_not_the_runner_up():
    r = best(5000, min_shift_hours=8)
    assert (r["best"], r["runner_up"], r["flips"]["under_qty"]["to"]) == ("machine", "hand", "buy")


def test_full_hit_week():
    # at 100 a day pork lasts 2.5 weeks, cabbage 20; the supplier moves in week 6
    assert best(100)["full_hit_week"] is None and best(100, shocks={"fuel": 10})["full_hit_week"] == 1
    assert best(100, shocks={"rent_energy": 10})["full_hit_week"] == 1
    assert best(100, shocks={"pork": 10})["full_hit_week"] == 6
    assert best(100, shocks={"pork": 10}, passthrough_lag_months=0)["full_hit_week"] == 4
    assert best(100, shocks={"cabbage": 10})["full_hit_week"] == 21
    assert best(100, shocks={"seasoning": 10})["full_hit_week"] == 6  # not stocked, but the supplier still waits
    assert best(100, shocks={"pork": 10}, pork_g=0, passthrough_lag_months=0)["full_hit_week"] == 1  # none in the recipe


def test_blank_buying_cost_leaves_buying_out():
    r = best(buy_case_price_date="2025-10")
    assert r["costs"]["buy"] is None and r["best"] in ("hand", "machine") and "buy" not in (r["best"], r["runner_up"])
    assert r["break_even_qty"] == {"hand": None, "machine": None}
    assert r["breakdown"]["buy"] is None and r["breakdown_today"]["buy"] is None


def test_reads_no_db(monkeypatch):
    prices = cost.load_prices()
    monkeypatch.setattr(cost.dbmod, "get_db", lambda *a, **k: pytest.fail("read the db"))
    opt.optimize(C, prices, 200, 2, {"pork": 20})


@pytest.mark.parametrize("bad,says", [
    ({"config": {**SHOP, "hand_share": 1.5}}, "hand_share must be a number from 0 to 1"), ({"config": {**SHOP, "hand_share": -0.1}}, "hand_share must"),
    ({"qty_per_day": 0}, "qty_per_day must be"), ({"qty_per_day": "200"}, "qty_per_day must be"), ({"qty_per_day": True}, "qty_per_day"),
    ({"menu_price": 0}, "menu_price must be"), ({"menu_price": -1}, "menu_price must be"), ({"menu_price": math.nan}, "menu_price"),
    ({"target_margin": 0.5}, "unknown"), ({"config": {**SHOP, "open_days_per_year": 367}}, "open_days_per_year must be a number above 0, up to 366"),
    ({"config": {**SHOP, "folders": 1.5}}, "staff must be a whole number"), ({"config": {**SHOP, "folders": 1_500_000}}, "staff must be"),
    *(({"config": {**SHOP, "steamers": n}}, "steamers must be a whole number from 1 to 3") for n in (0, 4, 1.5)),
    *(({"config": {**SHOP, "steamers": n}}, "steamers must be a number") for n in (True, "2")),
    ({"shocks": {"pork": -91}}, "shock pork must be"), ({"shocks": {"fuel": 301}}, "shock fuel must be"),
    ({"qty_per_day": math.inf}, "qty_per_day"), ({"menu_price": 10**400}, "menu_price"), ({"shocks": {"pork": math.nan}}, "pork must be"),
    ({"config": {**SHOP, "wage_hr": math.nan}}, "wage_hr must be"), ({"config": {**SHOP, "inventory_pork_lbs": math.inf}}, "inventory_pork_lbs"),
    ({"shocks": {"gas": 1}}, "unknown field gas"), ({"shocks": [1]}, "shocks must be"), ({"config": [1]}, "config must be"),
])
def test_route_rejects_bad_input(bad, says):
    r = app.test_client().post("/api/optimize", data=json.dumps({"config": SHOP, **bad}), content_type="application/json")
    assert r.status_code == 400 and r.json["ok"] is False and says in r.json["error"]


def test_broken_json_is_an_error_not_the_shops_values():
    for sent, kind in (("{bad", "application/json"), ('{"qty_per_day": 5}', "text/plain")):
        r = app.test_client().post("/api/optimize", data=sent, content_type=kind)
        assert r.status_code == 400 and "valid json" in r.json["error"]


def test_route_uses_the_shops_values_for_anything_left_out():
    client = app.test_client()
    r = client.post("/api/optimize", json={"config": SHOP})
    assert r.status_code == 200 and r.json == {"ok": True, **best()}
    assert r.json["shocks"] == NONE
    assert client.post("/api/optimize", json={"config": SHOP, "qty_per_day": 20, "shocks": {"pork": -90}}).json["qty_per_day"] == 20
    r = client.post("/api/optimize", json={"config": C})  # everything in the file is null in these tests
    assert r.status_code == 400 and "missing assumptions: qty_per_day" in r.json["error"]


def test_many_at_once_are_the_same_as_one_at_a_time():
    client = app.test_client()
    plans = [{"config": SHOP}, {"config": SHOP, "qty_per_day": 35, "menu_price": 1.5}, {"config": SHOP, "shocks": {"pork": 50, "fuel": -20}},
             {"config": {**SHOP, "hand_share": 0.3, "folders": 2}, "qty_per_day": 900}]
    alone = [client.post("/api/optimize", json=p).json for p in plans]
    r = client.post("/api/optimize/many", json={"plans": plans})
    assert r.status_code == 200 and [{"ok": True, **one} for one in r.json["results"]] == alone
    assert len({json.dumps(one) for one in alone}) == 4
    assert client.post("/api/optimize/many", json={}).json == {"ok": True, "results": []}


@pytest.mark.parametrize("bad,says", [
    ({"config": SHOP, "qty_per_day": 0}, "qty_per_day must be a number above 0"), ({"config": {**SHOP, "folders": 1.5}}, "staff must be"),
    ({"config": SHOP, "menu_price": "2"}, "menu_price must be a number up to"), ({"config": {"wage": 1}}, "unknown field wage"),
    ({"volume": 2}, "unknown field volume: use qty_per_day"), ({"prices": {}}, "unknown field prices"), ("x", "plans: each must be an object"),
    (None, "missing assumptions: qty_per_day"), ({}, "missing assumptions: qty_per_day"),  # nothing given, and the file is all null in these tests
])
def test_one_bad_plan_refuses_them_all_with_its_reason(bad, says):
    r = app.test_client().post("/api/optimize/many", json={"plans": [{"config": SHOP}, bad]})
    assert r.status_code == 400 and r.json["ok"] is False and r.json["error"].startswith(says)


def test_a_dozen_plans_at_most():
    c = app.test_client()
    assert c.post("/api/optimize/many", json={"plans": [{"config": SHOP}] * 12}).status_code == 200
    r = c.post("/api/optimize/many", json={"plans": [{"config": SHOP}] * 13})
    assert r.status_code == 400 and r.json["error"] == "plans must be a list of at most 12"
