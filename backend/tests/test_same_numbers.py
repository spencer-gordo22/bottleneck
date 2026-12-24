"""Summary, scenario, simulate (and sweep, and each decision's saved result) give the same numbers whether the inputs
come from assumptions.json or from the objects. tests/fixtures/same_numbers.json was saved from the code before the
cost model read objects (commit eda7520), with the made-up values and prices below."""
import json
import sys
from pathlib import Path

TESTS = Path(__file__).resolve().parent
sys.path.insert(0, str(TESTS.parent))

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
                           ("buy_machine", {}), ("switch_mode", {"to": "buy"}),
                           ("respond_to_shock", {"shocks": {"pork": 0.1}, "response": "raise_menu_price",
                                                 "menu_price_per_dumpling": 2})]:
        out[action] = post(f"/api/actions/{action}", role="owner", reason="same numbers", inputs=inputs)
    out["summary_after"] = c.get("/api/summary").json
    out["decisions"] = [{k: v for k, v in d.items() if k != "at"} for d in c.get("/api/decisions").json]
    out["review"] = c.get("/api/decisions/1/review").json
    return out


def test_same_numbers_as_before_objects(assume):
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
