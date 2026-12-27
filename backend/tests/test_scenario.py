import math
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import cost  # noqa: E402
from app import app  # noqa: E402
from cost import GRAMS_PER_LB as G, CostError, buy_cost, make_cost, sweep  # noqa: E402
from scenario import break_even, run, run_out, weighted_price  # noqa: E402
from test_cost import CFG, sandbox  # noqa: E402,F401  made-up values; sandbox is the autouse db + prices fixture

# made-up: 10 g of each ingredient at 100/day, 5 days/week -> U lbs of each used per week
U = 10 / G * 100 * 5
C = {**CFG, "inventory_pork_lbs": 2.5 * U, "inventory_flour_lbs": 100, "inventory_cabbage_lbs": 20 * U}


def test_run_out_week_math():
    assert run_out(10, 5) == (2, 2) and run_out(11, 5) == (2.2, 3)
    assert run_out(0, 5) == (0, 0) and run_out(5, 0) == (None, None)
    assert run_out(10.0001, 5)[1] == run_out(9.9999, 5)[1] == 2 and run_out(10.01, 5)[1] == 3  # typed amounts are rounded
    r = run({}, 100, C)["run_out"]
    assert r["pork"]["lbs_per_week"] == pytest.approx(U)
    assert (r["pork"]["weeks_of_stock"], r["pork"]["run_out_week"]) == (pytest.approx(2.5), 3)
    assert (r["flour"]["weeks_of_stock"], r["flour"]["run_out_week"]) == (pytest.approx(100 / U), 10)
    assert r["cabbage"]["run_out_week"] is None  # 20 weeks of stock, past the 16-week window
    assert run({}, 200, C)["run_out"]["pork"]["run_out_week"] == 2  # double volume runs out sooner


def test_weighted_average_price():
    assert weighted_price(1, 2.5, 1, 4, 5) == 4
    assert weighted_price(3, 2.5, 1, 4, 5) == 4.5  # half old stock, half new
    assert weighted_price(4, 2.5, 1, 4, 5) == 5

    weeks = run({"pork": 0.2}, 100, C)["weeks"]
    base = make_cost(CFG, 100)["per_dumpling"]
    full = 10 * 4 * 0.2 / G * (1 + 0.1)  # 10 g pork, latest price 4, +20%, plus waste
    make = [w["make_per_dumpling"] - base for w in weeks]
    assert make[:2] == pytest.approx([0, 0])  # weeks 1-2: old pork only
    assert make[2] == pytest.approx(full / 2)  # week 3: pork runs out halfway
    assert make[3:] == pytest.approx([full] * 13)


def test_buy_side_unchanged_until_the_lag_passes():
    r = run({"pork": 0.2}, 100, C)
    base = buy_cost(CFG, 100)["per_dumpling"]
    extra = 0.5 * (78 - 70) / G  # passthrough 0.5 * basket change in usd (pork 4 -> 4.8, 10 g of it)
    assert r["buy_price_change_week"] == 6  # lag 1 month = 4.35 weeks
    buy = [w["buy_per_dumpling"] for w in r["weeks"]]
    assert buy[:5] == pytest.approx([base] * 5)
    assert buy[5:] == pytest.approx([base + extra] * 11)

    r = run({"pork": 0.2}, 100, {**C, "passthrough_lag_months": 0})
    assert r["buy_price_change_week"] == 1
    assert r["weeks"][0]["buy_per_dumpling"] > buy_cost({**CFG, "passthrough_lag_months": 0}, 100)["per_dumpling"]


def test_gas_shock_moves_both_sides_in_week_1():
    w1 = run({"gas": 0.5}, 100, C)["weeks"][0]
    m, b = make_cost(CFG, 100), buy_cost(CFG, 100)
    assert w1["make_per_dumpling"] == pytest.approx(m["per_dumpling"] + m["breakdown"]["delivery"] * 0.5)
    assert w1["buy_per_dumpling"] == pytest.approx(b["per_dumpling"] + b["breakdown"]["delivery"] * 0.5)


def test_seasoning_moves_making_in_week_1_and_buying_by_the_suppliers_share():
    base, up = run({}, 100, C), run({"seasoning": 0.5}, 100, C)
    rise = CFG["other_filling_g"] * CFG["other_filling_usd_per_lb"] / G * 0.5
    assert rise > 0
    make, buy = ([a[f"{side}_per_dumpling"] - b[f"{side}_per_dumpling"] for a, b in zip(up["weeks"], base["weeks"])] for side in ("make", "buy"))
    assert make == pytest.approx([rise * (1 + CFG["waste_pct"])] * 16)  # no stock of it is counted
    change = up["buy_price_change_week"]
    assert buy == pytest.approx([0] * (change - 1) + [rise * CFG["passthrough_pct"]] * (17 - change))


def test_rent_moves_only_making_from_week_1():
    base, up = run({}, 100, C), run({"rent_energy": 0.5}, 100, C)
    assert [a["make_per_dumpling"] - b["make_per_dumpling"] for a, b in zip(up["weeks"], base["weeks"])] == pytest.approx([0.5 * CFG["rent_energy_per_day"] / 100] * 16)
    assert [w["buy_per_dumpling"] for w in up["weeks"]] == [w["buy_per_dumpling"] for w in base["weeks"]]
    assert up["break_even_qty"]["after"] > up["break_even_qty"]["before"] == base["break_even_qty"]["before"]


def test_kitchen_costs_move_buying_too_once_it_runs_a_second_steamer():
    c = {**C, "steamers": 2}  # 7 a day more
    one, base, up = run({"rent_energy": 0.5}, 100, C), run({}, 100, c), run({"rent_energy": 0.5}, 100, c)
    for side, kitchen in (("make", C["rent_energy_per_day"] + 7), ("buy", 7)):
        rise = [a[f"{side}_per_dumpling"] - b[f"{side}_per_dumpling"] for a, b in zip(up["weeks"], base["weeks"])]
        assert rise == pytest.approx([0.5 * kitchen / 100] * 16)  # from week 1
    assert up["break_even_qty"] == pytest.approx(one["break_even_qty"])  # the same on both sides


def test_break_even_before_is_where_the_costs_meet():
    q = run({}, 100, C)["break_even_qty"]["before"]
    assert make_cost(CFG, q)["per_dumpling"] == pytest.approx(buy_cost(CFG, q)["per_dumpling"])
    assert run({}, 100, C)["break_even_qty"]["after"] == pytest.approx(q)  # no shock, no move


@pytest.mark.parametrize("hours,below", [(0.5, False), (4, True)])  # shift full at 50 and at 400 dumplings
def test_break_even_on_either_side_of_a_full_shift(hours, below):
    c = {**C, "min_shift_hours": hours}
    q = run({}, 100, c)["break_even_qty"]["before"]
    assert (q < 100 * hours) == below
    assert make_cost(c, q)["per_dumpling"] == pytest.approx(buy_cost(c, q)["per_dumpling"])
    lo, hi = int(q), int(q) + 1  # the sweep finds the same place
    assert sweep(c, [1, lo, hi, 5000])["break_even_qty"] == [pytest.approx(q, abs=0.01)]


def test_break_even_right_on_the_bend_and_never():
    make = lambda q: max(60, q / 5) / q + 1  # noqa: E731  bends at 300, where it is 1.2
    assert break_even(make, lambda q: 1.2 + 0 / q, [300]) == pytest.approx(300)
    assert break_even(make, lambda q: 1.1, [300]) is None


def test_break_even_solves_each_stretch_between_bends():
    # a day costs 60 up to 300, 0.2 a dumpling more up to 400, nothing more up to 420, then 0.2 a dumpling more again
    make = lambda q: (60 + 0.2 * (max(0, min(q, 400) - 300) + max(0, q - 420))) / q  # noqa: E731
    be = lambda price: break_even(make, lambda q: price, [300, 400, 420])  # noqa: E731
    assert (be(0.25), be(0.195)) == pytest.approx((60 / 0.25, 80 / 0.195))
    assert be(0.19) is None  # 80 / 420 is as low as it gets


def test_buying_rises_by_its_share_of_the_ingredient_dollars():
    c = {**C, "passthrough_pct": 0.7}
    r = run({"pork": 0.5, "flour": 0.5, "cabbage": 0.5}, 100, c)
    basket = lambda up: cost._ingredients({**c, "cabbage_usd_per_lb": up}, 4 * up, 1 * up, 1)  # noqa: E731
    rise = r["weeks"][15]["buy_per_dumpling"] - r["weeks"][0]["buy_per_dumpling"]
    assert rise == pytest.approx(0.7 * (basket(1.5) - basket(1))) == pytest.approx(0.7 * 10 * (2 + 0.5 + 0.5) / G)
    # a dearer case doesn't change what the ingredients in it cost
    dear = run({"pork": 0.5, "flour": 0.5, "cabbage": 0.5}, 100, {**c, "buy_case_price": 500})["weeks"]
    assert dear[15]["buy_per_dumpling"] - dear[0]["buy_per_dumpling"] == pytest.approx(rise)


# make pays the whole ingredient rise, on what it throws out too; buy pays at most the whole rise. so making needs more
# volume to win when pork rises, whatever share the supplier passes on, and less so the bigger the share.
def test_break_even_moves_up_when_pork_rises():
    after = []
    for passthrough in (0.05, 1.0):
        be = run({"pork": 0.2}, 100, {**C, "passthrough_pct": passthrough})["break_even_qty"]
        assert be["after"] > be["before"]
        after.append(be["after"])
    assert after[0] > after[1]


def test_blank_passthrough_leaves_buy_and_break_even_blank():
    r = run({"pork": 0.2}, 100, {**C, "buy_case_price_date": "2025-10"})
    assert all(w["buy_per_dumpling"] is None for w in r["weeks"])
    assert r["break_even_qty"] == {"before": None, "after": None} and r["notes"]


@pytest.mark.parametrize("bad", [{"beef": 0.1}, {"pork": -1}, {"pork": True}, {"gas": "0.1"}, {"pork": math.nan}, [0.1]])
def test_bad_shocks_rejected(bad):
    with pytest.raises(CostError, match="shock"):
        run(bad, 100, C)


def test_missing_inventory_is_listed():
    with pytest.raises(CostError, match="missing assumptions: inventory_pork_lbs"):
        run({}, 100, {**C, "inventory_pork_lbs": None})


def test_scenario_route():
    client = app.test_client()
    r = client.post("/api/scenario", json={"shocks": {"pork": 0.2}, "qty_per_day": 100, "config": C})
    assert r.status_code == 200 and r.json["ok"] and len(r.json["weeks"]) == 16
    r = client.post("/api/scenario", json={"shocks": {"beef": 1}, "qty_per_day": 100, "config": C})
    assert r.status_code == 400 and "unknown field beef" in r.json["error"]
    r = client.post("/api/scenario", json={"shocks": {}, "config": C})
    assert r.status_code == 400 and "qty_per_day" in r.json["error"]


def test_learning_lowers_hand_cost_over_the_weeks():
    r = run({}, 100, {**C, "learning_rate": 0.2, "first_batch": 500})  # made-up
    l = r["learning"]
    assert l["status"] == "computed"
    assert l["week_1"] == pytest.approx({"fold_rate_per_hr": 100, "hand_labor_per_dumpling": 20 / 100})
    # week 16 starts after 15 weeks * 5 days * 100 = 7500 folded, on top of the 500
    rate16 = 100 * (8000 / 500) ** -math.log2(0.8)
    assert l["week_16"]["fold_rate_per_hr"] == pytest.approx(rate16)
    make = [w["make_per_dumpling"] for w in r["weeks"]]
    assert make[0] == pytest.approx(make_cost(CFG, 100)["per_dumpling"])
    assert make[15] == pytest.approx(make[0] - 20 / 100 + 20 / rate16)
    assert all(a > b for a, b in zip(make, make[1:]))  # every week a little cheaper


def test_learning_saves_nothing_until_the_shift_is_full():
    c = {**C, "learning_rate": 0.2, "first_batch": 500, "min_shift_hours": 3}  # made-up; a shift folds 300 in week 1
    r = run({}, 100, c)
    l = r["learning"]
    assert l["week_16"]["fold_rate_per_hr"] > l["week_1"]["fold_rate_per_hr"]
    assert l["week_16"]["hand_labor_per_dumpling"] == l["week_1"]["hand_labor_per_dumpling"] == pytest.approx(3 * 20 / 100)
    l = run({}, 400, c)["learning"]  # 4 hours of folding in week 1, squeezed to the 3 hour minimum by week 16
    assert l["week_1"]["hand_labor_per_dumpling"] == pytest.approx(20 / 100)
    assert l["week_16"]["hand_labor_per_dumpling"] == pytest.approx(3 * 20 / 400)
    week = run({}, 400, {**c, "min_shift_hours": 0, "prep_cleanup_minutes_per_day": 60})["learning"]["week_16"]  # practice doesn't shorten prep
    assert week["hand_labor_per_dumpling"] == pytest.approx(20 / week["fold_rate_per_hr"] + 20 / 400)


def test_null_learning_rate_means_no_learning_and_is_listed():
    r = run({}, 100, {**C, "first_batch": 500})
    assert r["learning"]["status"] == "not_computed" and r["learning"]["missing"] == ["learning_rate"]
    assert r["learning"]["week_1"] == r["learning"]["week_16"]
    assert len({round(w["make_per_dumpling"], 12) for w in r["weeks"]}) == 1  # flat


def test_making_with_both_runs_at_todays_fold_rate():
    c = {**C, "labor_mode": "mixed", "hand_share": 0.4, "min_shift_hours": 3, "learning_rate": 0.2, "first_batch": 500}
    r = run({"pork": 0.2}, 100, c)
    assert r["learning"] == {"status": "not_applicable", "note": "learning is only worked out for folding all of it by hand"}
    assert r["weeks"][0]["make_per_dumpling"] == pytest.approx(make_cost(c, 100)["per_dumpling"])
    q = r["break_even_qty"]["before"]
    assert make_cost(c, q)["per_dumpling"] == pytest.approx(buy_cost(c, q)["per_dumpling"])
    lo, hi = int(q), int(q) + 1  # the sweep finds the same place
    assert sweep(c, [1, lo, hi, 5000])["break_even_qty"] == [pytest.approx(q, abs=0.01)]


def test_machine_rate_does_not_learn():
    r = run({}, 100, {**C, "labor_mode": "machine", "learning_rate": 0.2, "first_batch": 500})
    assert r["learning"]["status"] == "not_applicable"
    assert len({round(w["make_per_dumpling"], 12) for w in r["weeks"]}) == 1


def test_bad_dumplings_are_practice_too():
    c = {**C, "learning_rate": 0.2, "first_batch": 500}
    sold, made = run({}, 800, {**c, "hand_scrap_pct": 0.2})["learning"], run({}, 1000, c)["learning"]  # 1000 made is 800 sold
    assert sold["week_16"]["fold_rate_per_hr"] == pytest.approx(made["week_16"]["fold_rate_per_hr"])
    assert sold["week_16"]["hand_labor_per_dumpling"] * 800 == pytest.approx(made["week_16"]["hand_labor_per_dumpling"] * 1000)
