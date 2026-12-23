import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app import app  # noqa: E402
from cost import GRAMS_PER_LB as G, CostError, buy_cost, make_cost  # noqa: E402
from scenario import run, run_out, weighted_price  # noqa: E402
from test_cost import CFG, sandbox  # noqa: E402,F401  made-up values; sandbox is the autouse db + prices fixture

# made-up: 10 g of each ingredient at 100/day, 5 days/week -> U lbs of each used per week
U = 10 / G * 100 * 5
C = {**CFG, "inventory_pork_lbs": 2.5 * U, "inventory_flour_lbs": 100, "inventory_cabbage_lbs": 20 * U}


def test_run_out_week_math():
    assert run_out(10, 5) == (2, 2) and run_out(11, 5) == (2.2, 3)
    assert run_out(0, 5) == (0, 0) and run_out(5, 0) == (None, None)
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
    extra = 0.5 * 0.5 * (78 / 70 - 1)  # case 0.5 * passthrough 0.5 * basket move (pork 4 -> 4.8)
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


def test_break_even_before_is_where_the_costs_meet():
    q = run({}, 100, C)["break_even_qty"]["before"]
    assert make_cost(CFG, q)["per_dumpling"] == pytest.approx(buy_cost(CFG, q)["per_dumpling"])
    assert run({}, 100, C)["break_even_qty"]["after"] == pytest.approx(q)  # no shock, no move


# make takes the whole ingredient rise; buy takes passthrough_pct of it on the case price.
# low passthrough: make rises more, so it needs more volume to win. full passthrough: the reverse.
@pytest.mark.parametrize("passthrough,direction", [(0.05, "up"), (1.0, "down")])
def test_break_even_moves_the_right_way_when_pork_rises(passthrough, direction):
    be = run({"pork": 0.2}, 100, {**C, "passthrough_pct": passthrough})["break_even_qty"]
    assert (be["after"] > be["before"]) == (direction == "up")


def test_blank_passthrough_leaves_buy_and_break_even_blank():
    r = run({"pork": 0.2}, 100, {**C, "buy_case_price_date": "2025-10"})
    assert all(w["buy_per_dumpling"] is None for w in r["weeks"])
    assert r["break_even_qty"] == {"before": None, "after": None} and r["notes"]


@pytest.mark.parametrize("bad", [{"beef": 0.1}, {"pork": -1}, {"pork": True}, {"gas": "0.1"}, [0.1]])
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
    assert r.status_code == 400 and "unknown shock" in r.json["error"]
    r = client.post("/api/scenario", json={"shocks": {}, "config": C})
    assert r.status_code == 400 and "qty_per_day" in r.json["error"]
