import sqlite3
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import cost  # noqa: E402
import db as dbmod  # noqa: E402
import import_prices  # noqa: E402
from app import app  # noqa: E402
from test_actions import VALUES, assume, shop  # noqa: E402,F401  made-up values; shop = autouse db + prices + assumptions
from test_cost import CFG  # noqa: E402
from test_simulator import DAY  # noqa: E402

FIXTURE_PRICES = Path(__file__).resolve().parent / "fixtures" / "prices"


@pytest.fixture
def client():
    return app.test_client()


def err(r, status):
    assert r.status_code == status and r.is_json, (r.status_code, r.data[:80])
    assert r.json["ok"] is False and r.json["error"]
    return r.json["error"]


def post(client, path, **body):
    return client.post(path, json=body)


def test_action_route_logs_and_returns_expected(client):
    r = post(client, "/api/actions/switch_mode", role="owner", reason="try buying", inputs={"to": "buy"})
    assert r.status_code == 200 and r.json["ok"] and r.json["status"] == "applied"
    assert r.json["changes"] == {"mode": "buy"} and r.json["expected"]["status"] == "computed"
    (d,) = client.get("/api/decisions").json
    assert d["action"] == "switch_mode" and d["inputs_json"] == {"to": "buy"} and d["config_json"]["mode"] == "buy"
    assert "pork_g" in client.get("/api/assumptions").json


def test_action_route_errors(client):
    assert "may not do this" in err(post(client, "/api/actions/buy_machine", role="prep_cook", reason="r"), 403)
    assert "unknown action" in err(post(client, "/api/actions/commit_make", role="owner", reason="r"), 404)
    assert "reason" in err(post(client, "/api/actions/buy_machine", role="owner", reason=""), 400)
    assert "inputs" in err(post(client, "/api/actions/switch_mode", role="owner", reason="r", inputs=[1]), 400)
    assert "json object" in err(client.post("/api/actions/buy_machine", json=[1, 2]), 400)


def test_proposal_routes(client):
    p = post(client, "/api/actions/propose_change", role="prep_cook", reason="buy a machine",
             inputs={"action": "buy_machine"}).json["decision_id"]
    q = post(client, "/api/actions/propose_change", role="kitchen_manager", reason="switch",
             inputs={"action": "switch_mode", "inputs": {"to": "buy"}}).json["decision_id"]
    assert {d["id"]: d["proposal_status"] for d in client.get("/api/decisions").json} == {q: "proposed", p: "proposed"}
    err(post(client, f"/api/proposals/{p}/approve", role="kitchen_manager", reason="ok"), 403)
    assert post(client, f"/api/proposals/{p}/approve", role="owner", reason="ok").json["status"] == "applied"
    assert post(client, f"/api/proposals/{q}/reject", role="owner", reason="no").json["status"] == "rejected"
    err(post(client, f"/api/proposals/{q}/approve", role="owner", reason="ok"), 409)
    err(post(client, "/api/proposals/999/reject", role="owner", reason="no"), 404)
    statuses = {d["id"]: d.get("proposal_status") for d in client.get("/api/decisions").json}
    assert statuses[p] == "approved" and statuses[q] == "rejected"


def test_review_route(client):
    d = post(client, "/api/actions/buy_machine", role="owner", reason="r").json["decision_id"]
    r = client.get(f"/api/decisions/{d}/review").json
    assert r["ok"] and r["flipped"] is False and r["make"]["difference"] == pytest.approx(0)
    err(client.get("/api/decisions/999/review"), 404)


def test_cost_sweep(client, assume):
    r = post(client, "/api/cost/sweep", config=CFG, quantities=[100, 200, 300, 400])
    assert r.status_code == 200 and r.json["ok"] and len(r.json["points"]) == 4
    assert len(r.json["break_even_qty"]) == 1 and r.json["notes"]
    assume({})
    assert "missing assumptions" in err(post(client, "/api/cost/sweep", config={}, quantities=[100]), 400)
    assert "config" in err(post(client, "/api/cost/sweep", config=[1], quantities=[100]), 400)
    for bad in (None, [], ["a"], [1.5]):
        assert "quantities" in err(post(client, "/api/cost/sweep", config=CFG, quantities=bad), 400)


def test_prices_route(client):
    conn = dbmod.get_db(write=True)
    conn.execute("DELETE FROM price_series")
    import_prices.load_prices(conn, FIXTURE_PRICES)
    conn.close()
    r = client.get("/api/prices/APU0000FD4101")
    assert r.json == {"series": "APU0000FD4101", "unit": "USD/lb",
                      "points": [{"date": "2000-01-01", "value": 1.0}, {"date": "2000-04-01", "value": 2.5}]}
    assert client.get("/api/prices/WPU01130211").json["unit"] == "index (1982=100)"
    err(client.get("/api/prices/NOPE"), 404)


def test_fresh_db_is_built_on_first_request(tmp_path, monkeypatch):
    monkeypatch.setattr(dbmod, "DB_PATH", tmp_path / "new" / "fresh.db")  # folder does not exist yet
    r = app.test_client().get("/api/decisions")
    assert r.status_code == 200 and r.json == []
    assert not list((tmp_path / "new").glob("*.building"))


def test_first_open_reloads_prices_and_keeps_the_log(client, monkeypatch):
    post(client, "/api/actions/buy_machine", role="owner", reason="r")
    monkeypatch.setattr(import_prices, "PRICES_DIR", FIXTURE_PRICES)  # pretend new csvs were saved
    monkeypatch.setattr(dbmod, "_fresh", set())  # a new process
    assert [p["date"] for p in client.get("/api/prices/APU0000FD4101").json["points"]] == ["2000-01-01", "2000-04-01"]
    assert len(client.get("/api/decisions").json) == 1


TOKEN = {"Reset-Token": "made-up"}


def test_reset_is_locked_without_the_right_token(client, monkeypatch):
    post(client, "/api/actions/buy_machine", role="owner", reason="r")

    def reset(headers=None):
        return client.post("/api/reset", json={"confirm": "reset"}, headers=headers)
    for unset in (lambda: monkeypatch.delenv("RESET_TOKEN", raising=False), lambda: monkeypatch.setenv("RESET_TOKEN", "")):
        unset()  # no token on the server: off, whatever is sent
        assert "reset is off" in err(reset(TOKEN), 403) and "reset is off" in err(reset({"Reset-Token": ""}), 403)
    monkeypatch.setenv("RESET_TOKEN", "made-up")
    for headers in (None, {"Reset-Token": ""}, {"Reset-Token": "wrong"}, {"Reset-Token": "made-up2"}, {"Reset-Token": "é"}):
        assert "Reset-Token" in err(reset(headers), 403)
    assert len(client.get("/api/decisions").json) == 1  # nothing wiped
    assert reset(TOKEN).json == {"ok": True}
    assert client.get("/api/decisions").json == []


def test_reset_needs_confirm_and_wipes(client, monkeypatch):
    monkeypatch.setenv("RESET_TOKEN", "made-up")
    client.environ_base["HTTP_RESET_TOKEN"] = "made-up"
    post(client, "/api/actions/buy_machine", role="owner", reason="r")
    assert "confirm" in err(post(client, "/api/reset"), 400)
    assert "confirm" in err(client.post("/api/reset", data="not json", content_type="text/plain"), 400)
    assert len(client.get("/api/decisions").json) == 1
    assert client.post("/api/reset", json={"confirm": "reset"}).json == {"ok": True}
    assert client.get("/api/decisions").json == []


def test_flask_errors_are_json(client):
    err(client.get("/api/nope"), 404)
    err(client.get("/api/decisions/abc/review"), 404)
    err(client.post("/api/decisions"), 405)


def test_crash_is_json_500(client, monkeypatch):
    def boom(**kw):
        raise RuntimeError("secret detail")
    monkeypatch.setattr(cost, "sweep", boom)
    assert err(post(client, "/api/cost/sweep", config=CFG, quantities=[1]), 500) == "internal error"


def test_root_serves_the_frontend(client, tmp_path, monkeypatch):
    (tmp_path / "index.html").write_text("<!doctype html><title>app</title>")
    monkeypatch.setattr(app, "static_folder", str(tmp_path))
    r = client.get("/")
    assert r.status_code == 200 and b"<title>app</title>" in r.data
    monkeypatch.setattr(app, "static_folder", str(tmp_path / "missing"))
    err(client.get("/"), 404)  # not built yet: json, not an html error page


def test_summary(client, assume):
    s = client.get("/api/summary").json
    assert s["ok"] and s["mode"] is None and s["labor_mode"] == "hand" and s["cheaper"] == "make"
    assert s["fold"] == s["break_even_fold"] == "machine"  # cheaper than by hand here, though the shop folds by hand
    assert s["make_per_dumpling"] == pytest.approx(cost.make_cost({**VALUES, "labor_mode": "machine"}, 300)["per_dumpling"])
    # by machine: 10 a day for the machine, 50 rent, 0.4 vs 0.8 a day for delivery, 20 / 500 to run it
    assert s["break_even_qty"] == pytest.approx((10 + 50 + 0.4 - 0.8) / (0.5 + 0.5 * 0.5 / 3 - 77 / cost.GRAMS_PER_LB - 20 / 500))
    assert s["hand"]["make_per_dumpling"] == pytest.approx(cost.make_cost(VALUES, 300)["per_dumpling"])
    assert s["hand"]["cheaper"] == "make" and 200 < s["hand"]["break_even_qty"] < 300 and s["hand"]["missing"] == []
    assert s["bottleneck"] is None and "steamer_capacity" in s["missing"]  # simulator values still null

    assume({**VALUES, **DAY})
    post(client, "/api/actions/switch_mode", role="owner", reason="r", inputs={"to": "buy"})
    s = client.get("/api/summary").json
    assert s["mode"] == "buy" and s["bottleneck"] == "steam" and s["missing"] == []

    assume({})
    s = client.get("/api/summary").json
    assert s["make_per_dumpling"] is None and s["break_even_qty"] is None and s["bottleneck"] is None
    assert s["fold"] is None and s["hand"]["cheaper"] is None and "wage_hr" in s["hand"]["missing"]
    assert "qty_per_day" in s["missing"] and "orders_per_hour" in s["missing"]


def test_summary_compares_buying_with_the_cheaper_way_to_fold(client, assume):
    def got(**changed):
        assume({**VALUES, **changed})
        s = client.get("/api/summary").json
        return s, s["hand"]
    # a machine no faster than a person never wins, and one with no price can't be compared: the answer is by hand
    for no_machine in ({"machine_rate_per_hr": 100}, {"machine_price": None}):
        s, hand = got(**no_machine)
        assert s["fold"] == s["break_even_fold"] == "hand"
        assert all(s[k] == hand[k] for k in ("make_per_dumpling", "cheaper", "break_even_qty"))
    # a dear machine wins at 1000 a day, but making first beats buying by hand, at a lower volume
    s, hand = got(machine_price=5000, qty_per_day=1000)
    assert (s["fold"], s["break_even_fold"], s["break_even_qty"]) == ("machine", "hand", hand["break_even_qty"])
    # by machine it always beats buying, so where hand folding catches up is not a break-even
    s, hand = got(machine_price=0, rent_energy_per_day=0, min_shift_hours=4)
    assert (s["cheaper"], s["break_even_qty"], s["break_even_fold"]) == ("make", None, None) and hand["break_even_qty"] > 0


def test_fresh_deploy_boots_clean(tmp_path, monkeypatch):
    monkeypatch.setattr(dbmod, "DB_PATH", tmp_path / "db" / "bottleneck.db")  # empty fly volume
    c = app.test_client()
    assert c.get("/api/summary").status_code == 200
    assert c.get("/api/prices/GASREGW").json["points"]  # saved csvs loaded
    assert post(c, "/api/actions/switch_mode", role="owner", reason="first", inputs={"to": "make"}).status_code == 200


# a db left on the fly volume by the drone version: its tables, with or without price_series
OLD_SCHEMA = """
CREATE TABLE orders (id INTEGER PRIMARY KEY, part_type TEXT, qty_accepted_needed INTEGER, status TEXT);
CREATE TABLE decisions (id INTEGER PRIMARY KEY, order_id INTEGER, choice TEXT, actor TEXT, role TEXT);
CREATE TABLE action_log (id INTEGER PRIMARY KEY, actor TEXT, action TEXT);
INSERT INTO orders VALUES (1, 'old', 500, 'open');
INSERT INTO decisions VALUES (1, 1, 'make', 'ann', 'production_manager');
"""


@pytest.mark.parametrize("with_prices", [False, True])
def test_old_fly_db_works_after_reset(tmp_path, monkeypatch, with_prices):
    path = tmp_path / "db" / "bottleneck.db"
    path.parent.mkdir()
    conn = sqlite3.connect(path)
    conn.executescript(OLD_SCHEMA + ("CREATE TABLE price_series (series TEXT, date TEXT, value REAL, unit TEXT);"
                                     if with_prices else ""))
    conn.close()
    monkeypatch.setattr(dbmod, "DB_PATH", path)
    monkeypatch.setattr(dbmod, "_fresh", set())  # a new process on deploy
    monkeypatch.setenv("RESET_TOKEN", "made-up")
    c = app.test_client()
    assert c.get("/api/decisions").status_code == 500  # old tables: broken until reset
    assert c.post("/api/reset", json={"confirm": "reset"}, headers=TOKEN).json == {"ok": True}  # reset never reads the old db
    assert c.get("/api/decisions").json == []
    assert c.get("/api/summary").status_code == 200 and c.get("/api/prices/GASREGW").json["points"]
    assert post(c, "/api/actions/switch_mode", role="owner", reason="r", inputs={"to": "make"}).status_code == 200
