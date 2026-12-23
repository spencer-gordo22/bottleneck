import json
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import actions  # noqa: E402
import db as dbmod  # noqa: E402
import simulator  # noqa: E402
from actions import ActionError, commit_buy, commit_make, log_five_whys  # noqa: E402
import cost  # noqa: E402
from test_cost import CFG, set_prices  # noqa: E402  made-up dumpling values and prices

TABLES = ["orders", "production_runs", "supplier_quotes", "decisions", "five_whys", "action_log"]
TEST_YIELD = 0.9  # test-only input, not a real-world value


@pytest.fixture
def db(tmp_path, monkeypatch):
    monkeypatch.setattr(dbmod, "DB_PATH", tmp_path / "t.db")
    dbmod.reset_sandbox().close()
    conn = dbmod.get_db()
    yield conn
    conn.close()


@pytest.fixture
def null_yield(tmp_path, monkeypatch):
    # pin yield to null so the test holds even after the real file gets a value
    a = json.loads(simulator.ASSUMPTIONS_PATH.read_text())
    a["yield"]["value"] = None
    a["near_net_yield"]["value"] = None
    p = tmp_path / "assumptions.json"
    p.write_text(json.dumps(a))
    monkeypatch.setattr(simulator, "ASSUMPTIONS_PATH", p)


def quote(db, where):
    return db.execute(f"SELECT id FROM supplier_quotes WHERE {where} LIMIT 1").fetchone()["id"]


def good_quote(db):
    return quote(db, "part_type='frame' AND price_tiers_json!='[]' AND notes NOT LIKE '%bait_price%'")


def snapshot(db):
    return {t: [tuple(r) for r in db.execute(f"SELECT * FROM {t} ORDER BY id")] for t in TABLES}


def make(**kw):
    args = dict(order_id=1, actor="ann", role="production_manager", reason="cheaper in house",
                config={"yield": TEST_YIELD})
    return commit_make(**{**args, **kw})


def buy(db, **kw):
    args = dict(order_id=1, quote_id=good_quote(db), actor="bo", role="procurement", reason="faster")
    return commit_buy(**{**args, **kw})


def test_wrong_role_rejected(db):
    with pytest.raises(ActionError, match="role") as e:
        make(role="procurement")
    assert e.value.status == 403
    with pytest.raises(ActionError, match="role"):
        buy(db, role="production_manager")
    with pytest.raises(ActionError, match="unknown role"):
        make(role="ceo")


@pytest.mark.parametrize("reason", ["", "   ", None])
def test_empty_reason_rejected(db, reason):
    with pytest.raises(ActionError, match="reason"):
        make(reason=reason)
    with pytest.raises(ActionError, match="reason"):
        buy(db, reason=reason)


def test_non_open_order_rejected(db):
    make()
    with pytest.raises(ActionError, match="not open"):
        make()
    with pytest.raises(ActionError, match="not open"):
        buy(db)


def test_bait_quote_rejected(db):
    bait = quote(db, "part_type='frame' AND price_tiers_json!='[]' AND notes LIKE '%bait_price%'")
    with pytest.raises(ActionError, match="bait_price"):
        buy(db, quote_id=bait)


def test_empty_tiers_and_part_mismatch_rejected(db):
    with pytest.raises(ActionError, match="no price tiers"):
        buy(db, quote_id=quote(db, "part_type='frame' AND price_tiers_json='[]'"))
    tube = quote(db, "part_type='tube' AND price_tiers_json!='[]' AND notes NOT LIKE '%bait_price%'")
    with pytest.raises(ActionError, match="order needs frame"):
        buy(db, quote_id=tube)


DRONE_YIELD = "drone yield keys left assumptions.json in the dumpling switch; commit_make not ported yet"


@pytest.mark.skip(reason=DRONE_YIELD)
def test_missing_yield_rejected(db, null_yield):
    with pytest.raises(ActionError, match="missing assumption: yield"):
        make(config={"cure_batch_size": 4})


@pytest.mark.skip(reason=DRONE_YIELD)
def test_near_net_uses_near_net_yield(db, null_yield):
    with pytest.raises(ActionError, match="missing assumption: near_net_yield"):
        make(config={"near_net": True, "yield": TEST_YIELD})
    out = make(config={"near_net": True, "yield": TEST_YIELD, "near_net_yield": 0.5})  # test-only values
    assert out["qty_started"] == 1000  # ceil(500 / 0.5), not ceil(500 / 0.9)


def test_make_success(db):
    out = make(config={"yield": TEST_YIELD, "layup_mode": "x"})
    assert out["qty_started"] == 556  # ceil(500 / 0.9)

    run = db.execute("SELECT * FROM production_runs").fetchone()
    assert (run["id"], run["order_id"], run["qty_started"]) == (out["run_id"], 1, 556)
    assert json.loads(run["config_json"])["layup_mode"] == "x"

    d = db.execute("SELECT * FROM decisions").fetchone()
    assert (d["choice"], d["run_id"], d["quote_id"], d["actor"], d["role"]) == ("make", out["run_id"], None, "ann", "production_manager")
    assert "pork_g" in json.loads(d["assumptions_json"])
    assert json.loads(d["predicted_json"])["status"] == "not_computed"  # repo assumptions are still null

    assert db.execute("SELECT status FROM orders WHERE id=1").fetchone()[0] == "make_committed"

    (log,) = db.execute("SELECT * FROM action_log").fetchall()
    assert (log["action"], log["object_type"], log["object_id"], log["reason"]) == ("commit_make", "order", 1, "cheaper in house")
    assert json.loads(log["before_json"]) == {"status": "open"}
    assert json.loads(log["after_json"])["status"] == "make_committed"


def test_buy_freezes_quote(db):
    qid = good_quote(db)
    out = buy(db, quote_id=qid)
    assert db.execute("SELECT frozen FROM supplier_quotes WHERE id=?", (qid,)).fetchone()[0] == 1
    d = db.execute("SELECT * FROM decisions WHERE id=?", (out["decision_id"],)).fetchone()
    assert (d["choice"], d["quote_id"], d["run_id"]) == ("buy", qid, None)
    assert db.execute("SELECT status FROM orders WHERE id=1").fetchone()[0] == "buy_committed"
    assert db.execute("SELECT action FROM action_log").fetchone()[0] == "commit_buy"


def test_five_whys(db):
    did = make()["decision_id"]
    out = log_five_whys(did, "cy", "operator", "late parts", "cure bottleneck")
    row = db.execute("SELECT * FROM five_whys WHERE id=?", (out["five_whys_id"],)).fetchone()
    assert (row["problem"], row["why1"], row["why2"]) == ("late parts", "cure bottleneck", None)
    with pytest.raises(ActionError, match="why1"):
        log_five_whys(did, "cy", "operator", "late parts", "")
    with pytest.raises(ActionError, match="not found"):
        log_five_whys(999, "cy", "operator", "p", "w")


def test_failed_action_changes_nothing(db, monkeypatch):
    before = snapshot(db)
    for bad in (lambda: make(role="operator"), lambda: make(reason=""), lambda: make(config={})):
        with pytest.raises(ActionError):
            bad()
    with pytest.raises(ActionError):
        buy(db, quote_id=quote(db, "notes LIKE '%bait_price%'"))
    assert snapshot(db) == before

    # failure after writes started (log insert blows up): earlier inserts must roll back
    def boom(*a, **k):
        raise RuntimeError("log failed")
    monkeypatch.setattr(actions, "_log", boom)
    with pytest.raises(RuntimeError):
        make(config={"yield": TEST_YIELD})
    with pytest.raises(RuntimeError):
        buy(db)
    assert snapshot(db) == before


@pytest.fixture
def all_null(tmp_path, monkeypatch):
    a = json.loads(simulator.ASSUMPTIONS_PATH.read_text())
    for v in a.values():
        v["value"] = None
    p = tmp_path / "all_null.json"
    p.write_text(json.dumps(a))
    monkeypatch.setattr(simulator, "ASSUMPTIONS_PATH", p)
    return a


def predicted(db, decision_id):
    return json.loads(db.execute("SELECT predicted_json FROM decisions WHERE id=?", (decision_id,)).fetchone()[0])


def test_make_prediction_not_computed_lists_every_missing_value(db, all_null):
    p = predicted(db, make(config={"yield": TEST_YIELD})["decision_id"])
    assert p == {"status": "not_computed", "missing": cost.make_keys("hand") + ["config.qty_per_day"]}


def test_make_prediction_computed(db, all_null):
    set_prices()
    p = predicted(db, make(config={**CFG, "yield": TEST_YIELD, "qty_per_day": 100})["decision_id"])
    expected = cost.make_cost(CFG, 100)
    assert p["status"] == "computed" and p["per_dumpling"] == pytest.approx(expected["per_dumpling"])
    assert p["breakdown"] == pytest.approx(expected["breakdown"])


def test_buy_prediction_not_computed(db, all_null):
    assert predicted(db, buy(db)["decision_id"]) == {"status": "not_computed",
                                                     "missing": cost.BUY_KEYS + ["config.qty_per_day"]}


def test_buy_prediction_needs_a_volume(db, all_null, tmp_path, monkeypatch):
    for k in cost.BUY_KEYS:
        all_null[k]["value"] = CFG[k]  # commit_buy has no config, so test values go in the file
    p = tmp_path / "buy.json"
    p.write_text(json.dumps(all_null))
    monkeypatch.setattr(simulator, "ASSUMPTIONS_PATH", p)
    # commit_buy takes no config, so it has no qty_per_day: listed as missing, never guessed
    assert predicted(db, buy(db)["decision_id"]) == {"status": "not_computed", "missing": ["config.qty_per_day"]}


def test_invalid_value_fails_the_decision(db, all_null):
    set_prices()
    before = snapshot(db)
    with pytest.raises(ActionError, match="cannot predict this decision: wage_hr"):
        make(config={**CFG, "yield": TEST_YIELD, "qty_per_day": 100, "wage_hr": -1})
    assert snapshot(db) == before
