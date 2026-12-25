import hmac
import json
import re
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import cost  # noqa: E402
import db as dbmod  # noqa: E402
import import_prices  # noqa: E402
import limits  # noqa: E402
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
    r = post(client, "/api/actions/switch_mode", role="owner", reason="try making", inputs={"to": "make"})
    assert r.status_code == 200 and r.json["ok"] and r.json["status"] == "applied"
    assert r.json["changes"] == {"mode": "make"} and r.json["expected"]["status"] == "computed"
    (d,) = client.get("/api/decisions").json
    assert d["action"] == "switch_mode" and d["inputs_json"] == {"to": "make"} and d["config_json"]["mode"] == "make"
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
             inputs={"action": "switch_mode", "inputs": {"to": "make"}}).json["decision_id"]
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


def test_a_restart_is_the_original_shop_with_the_files_as_they_are_now(client, assume, monkeypatch):
    post(client, "/api/actions/buy_machine", role="owner", reason="r")
    monkeypatch.setattr(import_prices, "PRICES_DIR", FIXTURE_PRICES)  # new csvs were saved
    a = json.loads(cost.ASSUMPTIONS_PATH.read_text())
    a["wage_hr"]["value"] = 99  # and a made-up edit to the file
    cost.ASSUMPTIONS_PATH.write_text(json.dumps(a))
    assert cost._assumptions()["wage_hr"]["value"] == VALUES["wage_hr"]  # neither is read on its own
    dbmod.build()
    assert client.get("/api/decisions").json == []
    assert [p["date"] for p in client.get("/api/prices/APU0000FD4101").json["points"]] == ["2000-01-01", "2000-04-01"]
    assert cost._assumptions()["wage_hr"]["value"] == 99


TOKEN = {"Reset-Token": "made-up"}


def test_reset_is_locked_without_the_right_token(client, monkeypatch):
    post(client, "/api/actions/buy_machine", role="owner", reason="r")

    def reset(headers=None):
        return client.post("/api/reset", json={"confirm": "reset"}, headers=headers)
    for unset in (lambda: monkeypatch.delenv("RESET_TOKEN", raising=False), lambda: monkeypatch.setenv("RESET_TOKEN", "")):
        unset()  # no token on the server: off, whatever is sent
        assert "reset is off" in err(reset(TOKEN), 403) and "reset is off" in err(reset({"Reset-Token": ""}), 403)
    monkeypatch.setenv("RESET_TOKEN", "made-up")
    for headers in (None, {"Reset-Token": ""}, {"Reset-Token": "wrong"}, {"Reset-Token": "made-up2"}, {"Reset-Token": "made-u"},
                    {"Reset-Token": "é"}):
        assert "Reset-Token" in err(reset(headers), 403)
    assert len(client.get("/api/decisions").json) == 1  # nothing wiped
    assert reset(TOKEN).json == {"ok": True}
    assert client.get("/api/decisions").json == []


def test_the_reset_token_is_compared_in_constant_time(client, monkeypatch):
    monkeypatch.setenv("RESET_TOKEN", "made-up")
    compared = []
    monkeypatch.setattr(hmac, "compare_digest", lambda a, b: compared.append((a, b)))  # None: not the same
    err(client.post("/api/reset", json={"confirm": "reset"}, headers=TOKEN), 403)  # so nothing else lets it in
    assert compared == [(b"made-up", b"made-up")]


def test_reset_needs_confirm_and_wipes(client, monkeypatch):
    monkeypatch.setenv("RESET_TOKEN", "made-up")
    client.environ_base["HTTP_RESET_TOKEN"] = "made-up"
    post(client, "/api/actions/buy_machine", role="owner", reason="r")
    assert "confirm" in err(post(client, "/api/reset"), 400)
    assert "confirm" in err(client.post("/api/reset", data="not json", content_type="text/plain"), 400)
    for bad in (["reset"], {"confirm": ["reset"]}, {"confirm": "reset", "all": True}):
        assert "confirm" in err(client.post("/api/reset", json=bad), 400)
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
    r = post(client, "/api/cost/sweep", config=CFG, quantities=[1])
    assert r.status_code == 500 and r.json == {"ok": False, "error": "internal error"}


def test_root_serves_the_frontend(client, tmp_path, monkeypatch):
    (tmp_path / "index.html").write_text("<!doctype html><title>app</title>")
    monkeypatch.setattr(app, "static_folder", str(tmp_path))
    r = client.get("/")
    assert r.status_code == 200 and b"<title>app</title>" in r.data
    monkeypatch.setattr(app, "static_folder", str(tmp_path / "missing"))
    err(client.get("/"), 404)  # not built yet: json, not an html error page


def test_a_huge_request_is_turned_away(client):
    assert err(post(client, "/api/actions/propose_change", role="owner", reason="x" * 100_000, inputs={"action": "buy_machine"}), 413) == "a request can be 32 KB at most"
    assert client.get("/api/decisions").json == []


def test_the_size_limit_is_32_kb(client):
    assert [client.post("/api/scenario", data=b" " * (32 * 1024 + more)).status_code == 413 for more in (0, 1)] == [False, True]


def test_a_sender_that_stops_halfway_is_cut_off_after_10_s(client):
    waits = []
    gunicorns = type("Socket", (), {"settimeout": lambda self, s: waits.append(s)})()
    client.get("/api/decisions", environ_overrides={"gunicorn.socket": gunicorns})
    assert waits == [10]


def test_the_server_has_one_worker_and_more_threads_than_one_address_can_take():
    cmd = json.loads(re.search(r"^CMD (.+)$", (Path(__file__).resolve().parents[2] / "Dockerfile").read_text(), re.M)[1])
    flag = dict(zip(cmd, cmd[1:]))
    assert flag["--workers"] == "1" and int(flag["--threads"]) > limits.AT_ONCE  # one worker holds all the copies


def test_summary(client, assume):
    s = client.get("/api/summary").json
    assert s["ok"] and s["mode"] == "buy" and s["labor_mode"] == "hand"
    # by machine: 10 a day for the machine, 50 rent, 0.4 vs 0.8 a day for delivery, 20 / 500 to run it
    assert s["break_even_qty"] == pytest.approx((10 + 50 + 0.4 - 0.8) / (0.5 + (0.5 * 15 - 77) / cost.GRAMS_PER_LB - 20 / 500))
    assert 300 < s["hand"]["break_even_qty"] < 400

    assume({})
    s = client.get("/api/summary").json
    assert s["break_even_qty"] is None and s["hand"]["break_even_qty"] is None


def test_summary_compares_buying_with_the_cheaper_way_to_fold(client, assume):
    def got(**changed):
        assume({**VALUES, **changed})
        s = client.get("/api/summary").json
        return s["break_even_qty"], s["hand"]["break_even_qty"]
    # a machine no faster than a person never wins, and one with no price can't be compared: the answer is by hand
    for no_machine in ({"machine_rate_per_hr": 100}, {"machine_price": None}):
        best, hand = got(**no_machine)
        assert best == hand > 0
    # a dear machine wins at 1000 a day, but making first beats buying by hand, at a lower volume
    best, hand = got(machine_price=8000, qty_per_day=1000)
    assert best == hand > 0
    # by machine it always beats buying, so where hand folding catches up is not a break-even
    best, hand = got(machine_price=0, rent_energy_per_day=0, min_shift_hours=4)
    assert best is None and hand > 0


def test_every_answer_has_the_security_headers(client, tmp_path, monkeypatch):
    (tmp_path / "index.html").write_text("<!doctype html>")
    monkeypatch.setattr(app, "static_folder", str(tmp_path))
    monkeypatch.setattr(cost, "sweep", None)  # crashes when called
    other = {"Origin": "https://example.com", "Access-Control-Request-Method": "POST"}
    answers = [client.get("/"), client.get("/index.html"), client.get("/api/summary", headers=other), client.get("/nope"),
               client.get("/api/decisions", headers={"X-Session": "bad"}), post(client, "/api/cost/sweep"),
               client.options("/api/scenario", headers=other)]
    assert [r.status_code for r in answers] == [200, 200, 200, 404, 400, 500, 200]
    for r in answers:
        csp = r.headers["Content-Security-Policy"]
        assert "default-src 'self';" in csp and "frame-ancestors 'none'" in csp and "unsafe" not in csp and "*" not in csp
        assert r.headers["X-Content-Type-Options"] == "nosniff" and r.headers["X-Frame-Options"] == "DENY"
        assert r.headers["Referrer-Policy"] == "strict-origin-when-cross-origin"
        assert not [h for h in r.headers.keys() if h.startswith("Access-Control")]  # other sites can't read answers
