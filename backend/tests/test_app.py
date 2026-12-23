import json
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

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


def err(r, status):
    assert r.status_code == status and r.is_json, (r.status_code, r.data[:80])
    assert r.json["ok"] is False and r.json["error"]
    return r.json["error"]


MAKE = {"order_id": 1, "actor": "a", "role": "production_manager", "reason": "r", "config": {"yield": 0.5}}
BUY = {"order_id": 1, "actor": "a", "role": "procurement", "reason": "r"}


def test_unknown_ids_are_404(client):
    assert "order 999" in err(client.post("/api/simulate", json={"order_id": 999, "config": {}}), 404)
    assert "order 999" in err(client.post("/api/actions/commit_make", json={**MAKE, "order_id": 999}), 404)
    assert "quote 99999" in err(client.post("/api/actions/commit_buy", json={**BUY, "quote_id": 99999}), 404)
    assert "decision 5" in err(client.post("/api/actions/five_whys", json={
        "decision_id": 5, "actor": "a", "role": "operator", "problem": "p", "why1": "w"}), 404)
    # quote is checked before any make value, so an empty config still reports the real problem
    assert "quote 99999" in err(client.post("/api/cost/sweep", json={
        "order_id": 1, "quote_id": 99999, "config": {}, "quantities": [10]}), 404)
    assert "order 999" in err(client.post("/api/cost/sweep", json={
        "order_id": 999, "quote_id": add_quote(FLAT), "config": CFG, "quantities": [10]}), 404)


def test_bad_input_is_400(client):
    assert "order_id is required" in err(client.post("/api/simulate", json={"config": CFG}), 400)
    assert "whole number" in err(client.post("/api/simulate", json={"order_id": "1", "config": CFG}), 400)
    assert "whole number" in err(client.post("/api/simulate", json={"order_id": {"x": 1}}), 400)
    assert "seed" in err(client.post("/api/simulate", json={"order_id": 1, "config": CFG, "seed": "x"}), 400)
    assert "json object" in err(client.post("/api/simulate", json=[1, 2]), 400)
    assert "config" in err(client.post("/api/actions/commit_make", json={**MAKE, "config": [1]}), 400)
    assert "reason" in err(client.post("/api/actions/commit_make", json={**MAKE, "reason": ""}), 400)
    assert "missing assumption" in err(client.post("/api/simulate", json={"order_id": 1, "config": {}}), 400)
    assert "confirm" in err(client.post("/api/reset", data="not json", content_type="text/plain"), 400)


def test_wrong_role_is_403(client):
    assert "role" in err(client.post("/api/actions/commit_make", json={**MAKE, "role": "procurement"}), 403)
    assert "role" in err(client.post("/api/actions/commit_buy", json={**BUY, "quote_id": add_quote(FLAT),
                                                                       "role": "operator"}), 403)
    assert "unknown role" in err(client.post("/api/actions/five_whys", json={
        "decision_id": 1, "actor": "a", "role": "ceo", "problem": "p", "why1": "w"}), 403)


def test_flask_errors_are_json(client):
    err(client.get("/api/nope"), 404)
    err(client.post("/api/orders"), 405)
    err(client.get("/api/simulate"), 404)  # the static catch-all takes GETs, but it is still json


def test_crash_is_json_500(client, monkeypatch):
    def boom(**kw):
        raise RuntimeError("secret detail")
    monkeypatch.setattr(simulator, "run", boom)
    assert err(client.post("/api/simulate", json={"order_id": 1, "config": CFG}), 500) == "internal error"


def test_root_serves_the_frontend(client, tmp_path, monkeypatch):
    (tmp_path / "index.html").write_text("<!doctype html><title>app</title>")
    monkeypatch.setattr(app, "static_folder", str(tmp_path))
    r = client.get("/")
    assert r.status_code == 200 and b"<title>app</title>" in r.data
    monkeypatch.setattr(app, "static_folder", str(tmp_path / "missing"))
    err(client.get("/"), 404)  # not built yet: json, not an html error page


def test_prices_route(client):
    import import_prices
    db = dbmod.get_db(write=True)
    db.execute("DELETE FROM price_series")
    import_prices.load_prices(db, Path(__file__).resolve().parent / "fixtures" / "prices")
    db.close()
    r = client.get("/api/prices/APU0000FD4101")
    assert r.status_code == 200
    assert r.json == {"series": "APU0000FD4101", "unit": "USD/lb",
                      "points": [{"date": "2000-01-01", "value": 1.0}, {"date": "2000-04-01", "value": 2.5}]}
    assert client.get("/api/prices/WPU01130211").json["unit"] == "index (1982=100)"
    r = client.get("/api/prices/NOPE")
    assert r.status_code == 404 and r.json["ok"] is False
