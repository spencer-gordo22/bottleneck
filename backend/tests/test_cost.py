import itertools
import json
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import cost  # noqa: E402
import db as dbmod  # noqa: E402
import simulator  # noqa: E402
from cost import CostError, buy_cost, compare, crossings, make_cost, sweep  # noqa: E402

# made-up test values, not real-world numbers. spreads 0 + yield 1 => fully deterministic.
# per part, make (excl. tooling): material 20 + layup 5 + labor 30/hr * 13 min (6.5) + oven 60/hr * 130 min / 4 (32.5) = 64
CFG = {
    "layup_mode": "manual",
    "layup_manual_time_mean": 10, "layup_manual_time_spread": 0,
    "trim_time_mean": 8, "trim_time_spread": 0,
    "inspect_time_mean": 5, "inspect_time_spread": 0,
    "cure_batch_size": 4, "cure_cycle_time": 120, "cure_setup_time": 10, "cure_max_wait": 60,
    "yield": 1, "near_net_yield": 1, "minutes_per_day": 1440,
    "material_cost": 20, "layup_manual_cost": 5, "labor_rate": 30, "machine_rate": 60, "tooling_cost": 5000,
    # buy: 700 CNY / 7 = 100 USD; * 1.1 duty + 3 freight + 2 inspection = 115 USD landed
    "cny_per_usd": 7, "duty": 0.1, "freight": 3, "inspection_cost": 2, "freight_days": 5,
}
MAKE_VARIABLE, BUY_LANDED = 64, 115


@pytest.fixture(autouse=True)
def sandbox(tmp_path, monkeypatch):
    monkeypatch.setattr(dbmod, "DB_PATH", tmp_path / "t.db")
    dbmod.reset_sandbox().close()  # order 1: 500 frames, due in 30 days
    a = json.loads(simulator.ASSUMPTIONS_PATH.read_text())
    for v in a.values():
        v["value"] = None
    p = tmp_path / "assumptions.json"
    p.write_text(json.dumps(a))
    monkeypatch.setattr(simulator, "ASSUMPTIONS_PATH", p)


_ids = itertools.count()


def add_quote(tiers, lead_days=20, moq=None, part_type="frame"):
    conn = dbmod.get_db(write=True)
    qid = conn.execute(
        "INSERT INTO supplier_quotes (offer_id, part_type, price_tiers_json, lead_days, moq) VALUES (?, ?, ?, ?, ?)",
        (f"test-{next(_ids)}", part_type, json.dumps(tiers), lead_days, moq),
    ).lastrowid
    conn.commit()
    conn.close()
    return qid


FLAT = [{"qty": 1, "price": 700}]
TIERED = [{"qty": 10, "price": 150}, {"qty": 500, "price": 140}, {"qty": 1000, "price": 130}]


def test_make_cost_matches_hand_calculation():
    r = make_cost(1, CFG)
    assert r["parts_started"] == 500
    assert r["total_cost"] == pytest.approx(500 * MAKE_VARIABLE + 5000)
    assert r["cost_per_good_part"] == pytest.approx(MAKE_VARIABLE + 5000 / 500)
    assert r["breakdown"]["oven"] == pytest.approx(125 * 130 / 60 * 60)


def test_scrap_raises_make_cost():
    assert make_cost(1, {**CFG, "yield": 0.7})["cost_per_good_part"] > make_cost(1, CFG)["cost_per_good_part"]


def test_tooling_makes_per_part_fall_with_volume():
    small, big = make_cost(1, CFG, qty=100), make_cost(1, CFG, qty=1000)
    assert big["cost_per_good_part"] < small["cost_per_good_part"]


def test_buy_landed_cost_and_currency():
    r = buy_cost(1, add_quote(FLAT), CFG)
    assert r["landed_cost_per_part"] == pytest.approx(BUY_LANDED)
    assert r["total_cost"] == pytest.approx(500 * BUY_LANDED)


def test_tier_pick_and_minimum_qty():
    q = add_quote(TIERED)
    assert buy_cost(1, q, CFG, qty=500)["unit_price_cny"] == 140
    assert buy_cost(1, q, CFG, qty=499)["unit_price_cny"] == 150
    r = buy_cost(1, q, CFG, qty=5)  # below smallest tier: must buy 10
    assert (r["buy_qty"], r["unit_price_cny"]) == (10, 150)
    assert r["cost_per_good_part"] == pytest.approx(r["total_cost"] / 5)
    r = buy_cost(1, add_quote(TIERED, moq=600), CFG)  # moq forces 600
    assert (r["buy_qty"], r["unit_price_cny"]) == (600, 140)


def test_on_time_or_late():
    assert buy_cost(1, add_quote(FLAT, lead_days=25), CFG)["on_time"] is True  # 25 + 5 = 30
    assert buy_cost(1, add_quote(FLAT, lead_days=26), CFG)["on_time"] is False
    assert make_cost(1, CFG)["on_time"] is True  # ~11 days at 1440 min/day
    assert make_cost(1, {**CFG, "minutes_per_day": 480})["on_time"] is False  # ~34 days


def test_compare_picks_cheaper():
    r = compare(1, add_quote(FLAT), CFG)
    assert r["cheaper"] == "make"  # 74 vs 115 at qty 500


def test_missing_values_raise_clear_errors():
    with pytest.raises(CostError, match="lead_days is null"):
        buy_cost(1, add_quote(FLAT, lead_days=None), CFG)
    with pytest.raises(CostError, match="missing assumption: cny_per_usd"):
        buy_cost(1, add_quote(FLAT), {k: v for k, v in CFG.items() if k != "cny_per_usd"})
    with pytest.raises(CostError, match="missing assumption: tooling_cost"):
        make_cost(1, {k: v for k, v in CFG.items() if k != "tooling_cost"})


def test_crossings_interpolates():
    assert crossings([(0, 10), (10, -10)]) == [5]
    assert crossings([(0, 1), (10, 2)]) == []
    assert crossings([(0, 3), (10, 0), (20, -3)]) == [10]


def test_sweep_finds_break_even():
    # hand: 64 + 5000/N = 115  =>  N = 5000/51 ~ 98. buy is cheaper below, make above.
    r = sweep(1, add_quote(FLAT), CFG, quantities=[40, 80, 120, 160])
    (be,) = r["break_even_qty"]
    assert 80 < be < 120
    assert be == pytest.approx(5000 / (BUY_LANDED - MAKE_VARIABLE), rel=0.05)  # linear interp of a 1/N curve
    assert [p["cheaper"] for p in r["points"]] == ["buy", "buy", "make", "make"]
    with pytest.raises(CostError, match="quantities is required"):
        sweep(1, add_quote(FLAT), CFG, quantities=[])


@pytest.mark.parametrize("variant", [
    {},
    {"layup_mode": "automated", "layup_automated_time_mean": 6, "layup_automated_time_spread": 0,
     "layup_automated_cost": 9, "near_net": True},
    {"learning_enabled": True, "learning_rate": 0.8},
])
def test_required_keys_match_what_the_model_reads(variant):
    # guards cost.required_make_keys / simulator.required_keys against drifting from the real code
    full = {**CFG, **variant}
    assumptions = json.loads(simulator.ASSUMPTIONS_PATH.read_text())
    keys = cost.required_make_keys(full, assumptions)
    flags = {k: full[k] for k in ("layup_mode", "near_net", "learning_enabled") if k in full}
    make_cost(1, {**flags, **{k: full[k] for k in keys}})  # exactly these keys are enough
    for k in keys:
        with pytest.raises(CostError if k not in simulator.required_keys(full, assumptions) else simulator.SimulatorError,
                           match=f"missing assumption: {k}"):
            make_cost(1, {**flags, **{j: full[j] for j in keys if j != k}})


def test_buy_keys_match_what_buy_cost_reads():
    q = add_quote(FLAT)
    buy_cost(1, q, {k: CFG[k] for k in cost.BUY_KEYS})
    for k in cost.BUY_KEYS:
        with pytest.raises(CostError, match=f"missing assumption: {k}"):
            buy_cost(1, q, {j: CFG[j] for j in cost.BUY_KEYS if j != k})
