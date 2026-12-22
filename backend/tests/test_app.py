import json
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import actions  # noqa: E402
import db as dbmod  # noqa: E402
import simulator  # noqa: E402
from app import app  # noqa: E402
from test_cost import CFG, FLAT, add_quote  # noqa: E402  made-up test values only


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(dbmod, "DB_PATH", tmp_path / "t.db")
    dbmod.reset_sandbox().close()
    a = json.loads(simulator.ASSUMPTIONS_PATH.read_text())
    for v in a.values():
        v["value"] = None
    p = tmp_path / "assumptions.json"
    p.write_text(json.dumps(a))
    monkeypatch.setattr(simulator, "ASSUMPTIONS_PATH", p)
    monkeypatch.setattr(actions, "ASSUMPTIONS_PATH", p)
    return app.test_client()


def test_get_routes(client):
    orders = client.get("/api/orders").json
    assert orders[0]["qty_accepted_needed"] == 500 and orders[0]["is_sample"] == 1

    quotes = client.get("/api/quotes").json
    assert len(quotes) == 201
    assert isinstance(quotes[0]["price_tiers_json"], list) and isinstance(quotes[0]["notes"], dict)

    assert client.get("/api/runs").json == [] and client.get("/api/decisions").json == []
    assert "yield" in client.get("/api/assumptions").json

    client.post("/api/actions/commit_make", json={"order_id": 1, "actor": "a", "role": "production_manager",
                                                  "reason": "r", "config": {"yield": 0.5}})
    (run,) = client.get("/api/runs").json
    assert run["config_json"] == {"yield": 0.5}
    (d,) = client.get("/api/decisions").json
    assert d["choice"] == "make" and isinstance(d["assumptions_json"], dict)
    assert client.get("/api/actions").json[0]["after_json"]["status"] == "make_committed"


def test_simulate(client):
    r = client.post("/api/simulate", json={"order_id": 1, "config": CFG, "seed": 3})
    assert r.status_code == 200 and r.json["ok"] and r.json["parts_started"] == 500
    r = client.post("/api/simulate", json={"order_id": 1, "config": {}})
    assert r.status_code == 400 and "missing assumption" in r.json["error"]
    r = client.post("/api/simulate", json={"order_id": 1, "config": "nope"})
    assert r.status_code == 400 and "config" in r.json["error"]


def test_cost_sweep(client):
    q = add_quote(FLAT)
    r = client.post("/api/cost/sweep", json={"order_id": 1, "quote_id": q, "config": CFG,
                                             "quantities": [40, 80, 120, 160]})
    assert r.status_code == 200 and len(r.json["points"]) == 4 and len(r.json["break_even_qty"]) == 1

    r = client.post("/api/cost/sweep", json={"order_id": 1, "quote_id": add_quote(FLAT, lead_days=None),
                                             "config": CFG, "quantities": [100]})
    assert r.status_code == 400 and "lead_days is null" in r.json["error"]

    for bad in (None, [], ["a"], [1.5]):
        r = client.post("/api/cost/sweep", json={"order_id": 1, "quote_id": q, "config": CFG, "quantities": bad})
        assert r.status_code == 400 and "quantities" in r.json["error"]


def test_fresh_db_is_built_on_first_request(tmp_path, monkeypatch):
    monkeypatch.setattr(dbmod, "DB_PATH", tmp_path / "new" / "fresh.db")  # folder does not exist yet
    r = app.test_client().get("/api/orders")
    assert r.status_code == 200 and r.json[0]["qty_accepted_needed"] == 500
    assert not list((tmp_path / "new").glob("*.building"))


def test_reset_needs_confirm_and_wipes(client):
    client.post("/api/actions/commit_make", json={"order_id": 1, "actor": "a", "role": "production_manager",
                                                  "reason": "r", "config": {"yield": 0.5}})
    r = client.post("/api/reset", json={})
    assert r.status_code == 400 and "confirm" in r.json["error"]
    assert len(client.get("/api/runs").json) == 1
    assert client.post("/api/reset", json={"confirm": "reset"}).json == {"ok": True}
    assert client.get("/api/runs").json == [] and client.get("/api/actions").json == []
    assert client.get("/api/orders").json[0]["status"] == "open"
