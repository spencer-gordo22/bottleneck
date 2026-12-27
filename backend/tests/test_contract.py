"""Contract tests: call every route for real and type-check each response against frontend/src/types.ts.

The responses go into a throwaway .ts file as `const x: T.SomeType = <json>`; tsc then fails on any missing,
extra or wrongly typed field. Values come from tests/fixtures/example_config.json (fake, tests only).
"""
import json
import re
import subprocess
import sys
from pathlib import Path

import pytest

TESTS = Path(__file__).resolve().parent
ROOT = TESTS.parent.parent
sys.path.insert(0, str(TESTS.parent))

import cost  # noqa: E402
import db as dbmod  # noqa: E402
import import_prices  # noqa: E402
import ontology  # noqa: E402
from app import app  # noqa: E402

FIXTURE = TESTS / "fixtures" / "example_config.json"
FRONTEND = ROOT / "frontend"
TSC = FRONTEND / "node_modules" / ".bin" / "tsc"
EXAMPLE = json.loads(FIXTURE.read_text())


@pytest.fixture
def shop(tmp_path, monkeypatch):
    dbmod.build()  # real saved csv prices

    def assume(values):
        a = json.loads(cost.ASSUMPTIONS_PATH.read_text())
        for k, v in a.items():
            v["value"] = values.get(k)
        p = tmp_path / f"assumptions-{len(list(tmp_path.glob('assumptions-*')))}.json"
        p.write_text(json.dumps(a))
        monkeypatch.setattr(cost, "ASSUMPTIONS_PATH", p)
        conn = dbmod.get_db(write=True)  # copy the new file into the objects, as a restart would
        with conn:
            ontology.seed(conn)
        conn.close()
    assume(EXAMPLE["values"])
    return app.test_client(), assume


def test_fixture_is_labeled_and_stays_in_tests():
    assert EXAMPLE["note"].startswith("test fixture, not real data")
    real = json.loads((ROOT / "data" / "assumptions.json").read_text())
    assert set(EXAMPLE["values"]) == set(real)  # covers every key
    app_code = [p for p in (ROOT / "backend").glob("*.py")] + list((FRONTEND / "src").glob("*.ts*"))
    assert not [p.name for p in app_code if "example_config" in p.read_text() or "fixtures" in p.read_text()]


@pytest.mark.skipif(not TSC.exists(), reason="frontend/node_modules missing: run npm install in frontend")
def test_every_route_matches_types_ts(shop, tmp_path, monkeypatch):
    client, assume = shop
    checks = []  # (TypeScript type, response json)

    def call(ts_type, method, path, body=None, status=200):
        r = client.get(path) if method == "get" else client.post(path, json=body)
        assert r.status_code == status, (path, r.json)
        checks.append((ts_type, r.json))
        return r.json

    def action(name, role="owner", **inputs):
        return call("T.ActionResult", "post", f"/api/actions/{name}", {"role": role, "reason": "contract", "inputs": inputs})

    call("T.Assumptions", "get", "/api/assumptions")
    call("T.Competitors", "get", "/api/competitors")
    for series in import_prices.SERIES:
        call("T.PriceSeries", "get", f"/api/prices/{series}")
    call("T.SweepResult", "post", "/api/cost/sweep", {"quantities": [100, 1000, 10000]})
    call("T.ScenarioResult", "post", "/api/scenario", {"shocks": {"pork": 0.1, "gas": 0.1}, "qty_per_day": 1000})
    call("T.ScenarioResult", "post", "/api/scenario", {"shocks": {}, "qty_per_day": 1000, "config": {"labor_mode": "machine"}})
    call("T.OptimizeResult", "post", "/api/optimize", {})
    call("T.OptimizeResult", "post", "/api/optimize", {"qty_per_day": 20, "shocks": {"pork": 50, "fuel": -20}})
    call("T.OptimizeResult", "post", "/api/optimize", {"config": {"hand_share": 0.3}})
    call("T.OptimizeManyResult", "post", "/api/optimize/many", {"plans": [{}, {"qty_per_day": 20, "shocks": {"pork": 50}}]})
    for mode in ("hand", "machine"):
        call("T.SimulationResult", "post", "/api/simulate", {"mode": mode, "seed": 1})
        call("T.SimulationResult", "post", "/api/simulate", {"mode": mode, "fold_ahead": False})
    call("T.SimulationResult", "post", "/api/simulate", {"fold_ahead": False, "practice": "new"})
    call("T.Summary", "get", "/api/summary")
    call("T.ObjectTypes", "get", "/api/objects")
    for t in ontology.NAMES:
        for o in call("T.ObjectList", "get", f"/api/objects/{t}")["objects"]:
            call("T.ObjectDetail", "get", f"/api/objects/{t}/{o['id']}?role=prep_cook")
    call("T.ObjectDetail", "get", "/api/objects/ingredient/pork")
    call("T.ApiErrorBody", "get", "/api/objects/ingredient/gold", status=404)

    shock = {"pork": 0.1}
    action("order_supplies", role="kitchen_manager", ingredient="pork", lbs=10)
    action("change_recipe", role="kitchen_manager", pork_g=12)
    action("change_rule", min_pork_share=0.35)
    action("respond_to_shock", shocks=shock, response="absorb")
    action("respond_to_shock", shocks=shock, response="raise_menu_price", menu_price_per_dumpling=2)
    action("respond_to_shock", shocks=shock, response="change_recipe", pork_g=11)
    action("respond_to_shock", shocks=shock, response="switch_mode", to="make")
    action("switch_mode", to="buy")
    p1 = action("propose_change", role="prep_cook", action="buy_machine")["decision_id"]
    p2 = action("propose_change", role="prep_cook", action="switch_mode", inputs={"to": "make"})["decision_id"]
    call("T.ActionResult", "post", f"/api/proposals/{p1}/approve", {"role": "owner", "reason": "contract"})
    call("T.RejectResult", "post", f"/api/proposals/{p2}/reject", {"role": "owner", "reason": "contract"})
    for path in ("ingredient/pork", "recipe/house", "rule/min_pork_share", "supplier/frozen", "machine/fold_machine", "station/fold",
                 "price_series/APU0000FD4101", "decision/1", "shop/shop"):
        call("T.ObjectDetail", "get", f"/api/objects/{path}?role=owner")
    call("T.ObjectTypes", "get", "/api/objects")
    call("T.Summary", "get", "/api/summary")

    no_learning = {**EXAMPLE["values"], "learning_rate": None}
    assume(no_learning)
    call("T.ScenarioResult", "post", "/api/scenario", {"shocks": {}, "qty_per_day": 1000})
    assume({**EXAMPLE["values"], "setup_buildout": None})
    call("T.OptimizeResult", "post", "/api/optimize", {})
    assume({})  # every value null: the not_computed shapes
    action("switch_mode", to="make")
    call("T.Summary", "get", "/api/summary")
    call("T.Competitors", "get", "/api/competitors")
    call("T.Decision[]", "get", "/api/decisions")
    call("T.ApiErrorBody", "post", "/api/proposals/999/approve", {"role": "owner", "reason": "contract"}, status=404)
    monkeypatch.setenv("RESET_TOKEN", "made-up")
    client.environ_base["HTTP_RESET_TOKEN"] = "made-up"
    call("T.Ok", "post", "/api/reset", {"confirm": "reset"})

    src = [f"import type * as T from '{FRONTEND / 'src' / 'types.ts'}'"]
    src += [f"export const r{i}: {t} = {json.dumps(body)}" for i, (t, body) in enumerate(checks)]
    check = tmp_path / "contract.ts"
    check.write_text("\n".join(src) + "\n")
    out = subprocess.run([str(TSC), "--noEmit", "--strict", "--ignoreConfig", "--allowImportingTsExtensions",
                          "--target", "esnext", "--module", "esnext", "--moduleResolution", "bundler",
                          "--verbatimModuleSyntax", str(check)], cwd=FRONTEND, capture_output=True, text=True)
    errors = out.stdout + out.stderr
    # name the checked type for each failing line (response i is on line i + 2)
    failing = [f"line {i + 2}: {t}" for i, (t, _) in enumerate(checks) if f"contract.ts({i + 2}," in errors]
    assert out.returncode == 0, errors + "\n" + "\n".join(failing)


def test_the_page_greys_out_what_the_links_refuse():
    table = re.search(r"const ALLOWED.*? = {(.*?)\n}", (FRONTEND / "src" / "words.ts").read_text(), re.S)[1]
    page = {action: set(re.findall(r"\w+", roles)) for action, roles in re.findall(r"(\w+): \[(.*?)\]", table)}
    links = {}
    for _, role, name, _, action, _ in ontology.links(json.loads(cost.ASSUMPTIONS_PATH.read_text())):
        if name in ("can_do", "can_approve"):
            links.setdefault("approve" if name == "can_approve" else action, set()).add(role)
    assert page == links
