import json
import sqlite3
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import cost  # noqa: E402
import db as dbmod  # noqa: E402
import import_prices  # noqa: E402
import ontology  # noqa: E402
import sandbox  # noqa: E402
from app import app  # noqa: E402  starting the app builds the seed
from errors import ApiError  # noqa: E402

A, B = "a" * 32, "b" * 32
SEED = dbmod.SEED  # the one the app built, before the tests point it elsewhere


def test_the_seed_is_the_original_shop():
    assert SEED.is_relative_to(tempfile.gettempdir())
    conn = dbmod.get_db(path=SEED)
    try:
        assert conn.execute("SELECT COUNT(*) FROM decisions").fetchone()[0] == 0
        shop = ontology.config(conn)
        assert shop.pop("mode") == "buy" and "labor_mode" not in shop  # frozen in use, no machine
        assert shop == {k: a["value"] for k, a in json.loads(cost.ASSUMPTIONS_PATH.read_text()).items()}
        assert {s for (s,) in conn.execute("SELECT DISTINCT series FROM price_series")} == set(import_prices.SERIES)
        counts = dict(conn.execute("SELECT type, COUNT(*) FROM objects GROUP BY type").fetchall())
        assert counts == {t: len(ids) for t, ids in ontology.NAMES.items()}
    finally:
        conn.close()


@pytest.fixture
def seed(monkeypatch):
    dbmod.build()
    monkeypatch.setattr(sandbox, "_used", {})


@pytest.fixture
def clock(monkeypatch):
    now = [0]
    monkeypatch.setattr(sandbox, "clock", lambda: now[0])
    return now


def reasons(path):
    conn = dbmod.get_db(path=path)
    try:
        return [r for (r,) in conn.execute("SELECT reason FROM decisions")]
    finally:
        conn.close()


def decide(path, reason):
    conn = dbmod.get_db(write=True, path=path)
    with conn:
        conn.execute("INSERT INTO decisions (action, role, reason, status, inputs_json, changes_json, config_json, prices_json,"
                     " expected_json) VALUES ('buy_machine', 'owner', ?, 'applied', '{}', '{}', '{}', '{}', '{}')", (reason,))
    conn.close()


def test_each_session_has_its_own_file(seed):
    a, b = sandbox.path_for(A), sandbox.path_for(B)
    assert a != b and a.parent == b.parent == dbmod.SEED.parent
    decide(a, "only a's")
    assert reasons(a) == ["only a's"] and reasons(b) == reasons(dbmod.SEED) == []


def test_the_same_session_keeps_its_file(seed):
    decide(sandbox.path_for(A), "still here")
    assert reasons(sandbox.path_for(A)) == ["still here"]


@pytest.mark.parametrize("bad", [None, "", "a" * 31, "a" * 65, "A" * 32, "g" * 32, "a" * 32 + "\n", "../" + "a" * 32,
                                 "a" * 30 + "/b", "a" * 30 + ".b", "a" * 31 + "\0", 7, b"a" * 32])
def test_a_bad_id_is_turned_away_and_makes_no_file(seed, bad):
    before = sorted(dbmod.SEED.parent.iterdir())
    with pytest.raises(ApiError, match="X-Session") as e:
        sandbox.path_for(bad)
    assert e.value.status == 400 and sorted(dbmod.SEED.parent.iterdir()) == before


def test_requests_arriving_together_share_one_copy(seed, monkeypatch):
    copies, real = [], sandbox.shutil.copyfile
    monkeypatch.setattr(sandbox.shutil, "copyfile", lambda *a: (copies.append(a), real(*a)))
    with ThreadPoolExecutor(8) as pool:
        paths = set(pool.map(sandbox.path_for, [A] * 40))
    assert len(paths) == len(copies) == 1 and reasons(paths.pop()) == []


def test_a_copy_goes_after_an_idle_hour(seed, clock):
    a, b = sandbox.path_for(A), sandbox.path_for(B)
    decide(a, "gone soon")
    decide(b, "kept")
    clock[0] = 30 * 60
    sandbox.path_for(B)
    clock[0] = 60 * 60
    sandbox.path_for(B)
    assert a.exists()  # an hour to the second is not over it
    clock[0] += 1
    sandbox.path_for(B)
    assert not a.exists() and reasons(b) == ["kept"]
    assert reasons(sandbox.path_for(A)) == []  # back after an hour: the original shop again


def test_your_own_idle_copy_starts_over_too(seed, clock):
    decide(sandbox.path_for(A), "old")
    clock[0] = 60 * 60 + 1
    assert reasons(sandbox.path_for(A)) == []


def test_the_copy_used_longest_ago_makes_room(seed, clock, monkeypatch):
    assert sandbox.MOST == 500
    monkeypatch.setattr(sandbox, "MOST", 3)
    paths = {}
    for i, name in enumerate("abcad"):  # a is used again before d arrives, so b has waited longest
        clock[0] = i
        paths[name] = sandbox.path_for(name * 32)
    assert {name for name, p in paths.items() if p.exists()} == {"a", "c", "d"}
    assert len(list(dbmod.SEED.parent.glob("*.db"))) == 3 + 1  # and the seed


def test_a_throwaway_is_a_new_original_shop_each_time(seed):
    one, two = sandbox.throwaway(), sandbox.throwaway()
    decide(one, "gone after this")
    assert one != two and reasons(two) == [] and not sandbox._used  # never takes a visitor's place


def visitor(session):
    c = app.test_client()
    del c.environ_base["HTTP_X_SESSION"]
    if session is not None:
        c.environ_base["HTTP_X_SESSION"] = session
    return c


def act(c, action, **inputs):
    r = c.post(f"/api/actions/{action}", json={"role": "owner", "reason": "mine", "inputs": inputs})
    assert r.status_code == 200, r.json
    return r.json


def seen(c):
    """What a visitor sees: the log, the kinds of objects, the recipe and what a dumpling costs."""
    paths = ("/api/decisions", "/api/objects", "/api/objects/recipe/house", "/api/summary")
    return [c.get(p).json for p in paths] + [c.post("/api/cost/sweep", json={"quantities": [200]}).json]


def test_what_one_visitor_does_nobody_else_sees(seed):
    a, b = visitor(A), visitor(B)
    before = seen(b)
    assert seen(a) == before
    act(a, "buy_machine")
    act(a, "change_recipe", pork_g=20)
    assert all(mine != theirs for mine, theirs in zip(seen(a), before))
    assert seen(b) == before == seen(visitor("c" * 32))


def test_looking_at_a_decision_is_per_visitor(seed):
    a, b = visitor(A), visitor(B)
    assert act(a, "buy_machine")["decision_id"] == act(b, "switch_mode", to="make")["decision_id"] == 1
    assert [c.get("/api/objects/decision/1").json["name"] for c in (a, b)] == ["#1 buy machine", "#1 switch mode"]
    assert visitor("c" * 32).get("/api/objects/decision/1").status_code == 404


def test_without_a_session_each_call_gets_the_original_shop(seed):
    c = visitor(None)
    assert act(c, "buy_machine")["status"] == "applied"
    assert c.get("/api/decisions").json == [] == reasons(dbmod.SEED)
    assert not list(dbmod.SEED.parent.glob("once-*"))  # deleted once answered


def test_a_bad_session_is_a_plain_error(seed):
    r = visitor("../../etc/passwd").get("/api/decisions")
    assert r.status_code == 400 and r.json["ok"] is False and "X-Session" in r.json["error"]


def known(session):
    """A visitor whose page has had an answer for this id before."""
    c = visitor(session)
    c.environ_base["HTTP_X_SESSION_KNOWN"] = "1"
    return c


def assert_told(r, error):
    assert r.status_code == 404 and r.json == {"ok": False, "error": error, "unknown_session": True}


RESTARTED = "Your copy was reset when the server restarted."
CLEARED = "Your copy was reset to free up space."


def test_a_known_id_is_told_its_copy_went_with_a_restart(seed):  # the seed fixture is a server that just started
    before = sorted(dbmod.SEED.parent.iterdir())
    assert_told(known(A).get("/api/decisions"), RESTARTED)
    assert_told(known(A).post("/api/actions/buy_machine", json={"role": "owner", "reason": "mine", "inputs": {}}), RESTARTED)
    assert sorted(dbmod.SEED.parent.iterdir()) == before and reasons(dbmod.SEED) == []
    r = visitor(A).get("/api/decisions")  # the same id without the header: a new copy, the action never ran
    assert r.status_code == 200 and r.json == []


def test_a_known_id_with_its_copy_works_as_normal(seed):
    act(visitor(A), "buy_machine")
    act(known(A), "switch_mode", to="make")
    assert [d["action"] for d in known(A).get("/api/decisions").json] == ["switch_mode", "buy_machine"]


def test_a_known_id_is_told_its_copy_sat_unused(seed, clock):
    act(visitor(A), "buy_machine")
    clock[0] = 60 * 60 + 1
    assert_told(known(A).get("/api/decisions"), CLEARED)  # deleted by this very call
    assert_told(known(A).get("/api/decisions"), CLEARED)


def test_a_known_id_whose_copy_made_room_pushes_nobody_out(seed, monkeypatch):
    monkeypatch.setattr(sandbox, "MOST", 2)
    a, b, c = (sandbox.path_for(name * 32) for name in "abc")
    assert_told(known(A).get("/api/decisions"), CLEARED)
    assert_told(known("d" * 32).get("/api/decisions"), RESTARTED)
    assert [p.exists() for p in (a, b, c)] == [False, True, True] and list(sandbox._used) == [b, c]


def test_a_copy_cleared_during_a_decision_does_not_come_back_empty(seed):
    path = sandbox.path_for(A)
    path.unlink()
    with pytest.raises(sqlite3.OperationalError):
        dbmod.get_db(write=True, path=path)
    assert not path.exists()  # so the visitor is told it's gone, and gets a new one


def test_the_known_header_changes_nothing_for_a_bad_id_or_none(seed):
    bad = "../../etc/passwd"
    r = known(bad).get("/api/decisions")
    assert r.status_code == 400 and r.json == visitor(bad).get("/api/decisions").json
    assert known(None).get("/api/decisions").json == []


def test_each_copy_is_append_only(seed):
    act(visitor(A), "buy_machine")
    conn = dbmod.get_db(write=True, path=sandbox.path_for(A))
    for sql in ("UPDATE decisions SET reason = 'edited'", "DELETE FROM decisions"):
        with pytest.raises(sqlite3.DatabaseError, match="append-only"):
            conn.execute(sql)
    conn.close()


def test_reset_rebuilds_the_seed_and_leaves_visitors_alone(seed, monkeypatch):
    a = visitor(A)
    act(a, "buy_machine")
    decide(dbmod.SEED, "should not be here")
    monkeypatch.setenv("RESET_TOKEN", "made-up")
    assert a.post("/api/reset", json={"confirm": "reset"}, headers={"Reset-Token": "made-up"}).json == {"ok": True}
    assert visitor(B).get("/api/decisions").json == []
    assert [d["action"] for d in a.get("/api/decisions").json] == ["buy_machine"]
