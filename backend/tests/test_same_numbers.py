"""Summary, scenario, simulate (and sweep, and each decision's saved result) don't change by accident.
tests/fixtures/same_numbers.json first proved that reading inputs from the objects changed nothing (saved at eda7520).
Save it again only when the numbers change on purpose; last: hand labor paid in shifts, the
machine's operator and upkeep, then the summary comparing buying with the cheaper way to fold,
then actions returning what they changed, then the simulator saying how much fold times vary,
then the supplier passing on ingredient dollars instead of a % of the case,
then a target margin in the shop's config,
then a new shop starting out buying (mode only, no number moved),
then the operator's minimum shift in the shop's config,
then the summary saying whether the shop makes or buys,
then seasoning and rent as prices that can move (their 0 only, no number moved),
then prep hours in the shop's config (0 here, no number moved),
then the simulator folding the day's dumplings before opening unless told to fold to order,
then the simulator saying the folder's practice and the fold rate it used (no number moved),
then the simulator answering with the average and range of 30 days instead of one day,
then a folder's longest day in the shop's config (no number moved),
then the share folded by hand when the machine folds the rest, in the shop's config (0 here, no number moved),
then the target margin out of the shop's config, as nothing uses it (no number moved),
then the times to mix dough and filling in the shop's config (no number moved),
then what it costs to open the shop, in the shop's config (no number moved),
then the full lease in the shop's config (no number moved),
then the least it takes to open the shop, in the shop's config (no number moved),
then what the machine's price is made of, in the shop's config (no number moved),
then how much a good or bad day changes a folder's speed, in the shop's config (no number moved),
then more than one steamer in the shop's config (no number moved),
then the slowest machine the listings sell, in the shop's config (no number moved),
then the least pork share, now of all the filling, in the shop's config (made-up 0.5 -> 0.4 so 12 g still passes, no number moved),
then prep that grows with the dumplings: the time to mix dough and filling is paid, and the minutes to clean up replace the prep hours,
then the weight of the dough from the flour and its water, in the shop's config (no number moved),
then where folding by hand costs less than the machine again, from 99 to 152 a day here (no other number moved),
then the dumplings that come out bad, none, in the shop's config (no number moved)."""
import json
import sys
from pathlib import Path

TESTS = Path(__file__).resolve().parent
sys.path.insert(0, str(TESTS.parent))

import cost  # noqa: E402
import db as dbmod  # noqa: E402
from app import app  # noqa: E402
from test_actions import assume, shop  # noqa: E402,F401  autouse: fresh db, made-up prices, made-up values

GOLDEN = TESTS / "fixtures" / "same_numbers.json"
EXAMPLE = json.loads((TESTS / "fixtures" / "example_config.json").read_text())["values"]
VALUES = {**EXAMPLE, "buy_case_price_date": "2025-08"}  # inside the made-up prices, so the passthrough moves


def outputs(assume):
    assume(VALUES)
    c = app.test_client()

    def post(path, **body):
        r = c.post(path, json=body)
        assert r.status_code == 200, r.json
        return r.json

    out = {
        "summary": c.get("/api/summary").json,
        "scenario": post("/api/scenario", shocks={"pork": 0.2, "gas": 0.1}, qty_per_day=150),
        "scenario_machine": post("/api/scenario", shocks={"cabbage": 0.3}, qty_per_day=150, config={"labor_mode": "machine"}),
        "simulate_hand": post("/api/simulate", mode="hand", seed=3),
        "simulate_machine": post("/api/simulate", mode="machine", seed=1),
        "sweep": post("/api/cost/sweep", quantities=[50, 100, 1000, 5000]),
    }
    for action, inputs in [("change_recipe", {"pork_g": 12}), ("order_supplies", {"ingredient": "pork", "lbs": 5}),
                           ("buy_machine", {}), ("switch_mode", {"to": "make"}),
                           ("respond_to_shock", {"shocks": {"pork": 0.1}, "response": "raise_menu_price",
                                                 "menu_price_per_dumpling": 2})]:
        out[action] = post(f"/api/actions/{action}", role="owner", reason="same numbers", inputs=inputs)
    out["summary_after"] = c.get("/api/summary").json
    out["decisions"] = [{k: v for k, v in d.items() if k != "at"} for d in c.get("/api/decisions").json]
    return out


def test_same_numbers_as_saved(assume):
    assert outputs(assume) == json.loads(GOLDEN.read_text())


def test_without_config_the_models_use_the_shops_decided_state(assume):
    assume(VALUES)
    c = app.test_client()
    for action, inputs in [("change_recipe", {"pork_g": 12}), ("order_supplies", {"ingredient": "pork", "lbs": 5})]:
        c.post(f"/api/actions/{action}", json={"role": "owner", "reason": "r", "inputs": inputs})
    state = {"pork_g": 12, "inventory_pork_lbs": VALUES["inventory_pork_lbs"] + 5}
    # hand or machine stays a choice each request makes (default hand), as before
    for path, body in [("/api/scenario", {"shocks": {"pork": 0.2}, "qty_per_day": 150}),
                       ("/api/simulate", {"mode": "hand", "seed": 2}), ("/api/cost/sweep", {"quantities": [100]})]:
        assert c.post(path, json=body).json == c.post(path, json={**body, "config": state}).json


def test_a_decision_saved_midway_does_not_mix_into_a_result(assume, monkeypatch):
    assume(VALUES)
    calls = [("/api/cost/sweep", {"quantities": [50, 100]}), ("/api/scenario", {"shocks": {"pork": 0.2}, "qty_per_day": 150})]
    c = app.test_client()
    before = [c.post(p, json=b).json for p, b in calls]
    real = cost.make_cost

    def and_then_the_wage_doubles(*args):
        out = real(*args)
        conn = dbmod.get_db(write=True)
        with conn:
            conn.execute("UPDATE object_properties SET value = ? WHERE key = 'wage_hr'", (str(VALUES["wage_hr"] * 2),))
        conn.close()
        return out
    monkeypatch.setattr(cost, "make_cost", and_then_the_wage_doubles)
    for (path, body), expected in zip(calls, before):
        assume(VALUES)  # the wage back to where it started
        assert c.post(path, json=body).json == expected
