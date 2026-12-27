import threading

import pytest

import limits
import optimize
import sandbox
from app import app
from test_actions import assume, shop  # noqa: F401  autouse: fresh db, made-up values
from test_app import err


@pytest.fixture
def clock(monkeypatch):
    now = [600]
    monkeypatch.setattr(limits, "clock", lambda: now[0])
    return now


@pytest.fixture(autouse=True)
def no_seats_yet():
    limits._seats.clear()  # one made by the test before can still be in memory, with that test's AT_ONCE


def ask(ip="203.0.113.7", path="/api/reset"):
    return app.test_client().post(path, headers={"Fly-Client-IP": ip}, buffered=True)  # reads all of the answer


def test_the_61st_post_in_a_minute_waits_for_the_next(clock):
    clock[0] += 37.5
    assert {ask().status_code for _ in range(60)} == {403}  # answered: it has no token
    r = ask()
    assert err(r, 429) == "Too many requests from your network this minute. Wait 23 s and try again."
    assert r.headers["Retry-After"] == "23"
    assert ask("203.0.113.8").status_code == 403  # someone else
    assert ask(path="/api/proposals/1/approve").status_code != 429  # another route
    assert app.test_client().get("/api/decisions", headers={"Fly-Client-IP": "203.0.113.7"}).status_code == 200  # reading
    clock[0] = 660
    assert ask().status_code == 403 and len(limits._counts) == 1  # the old minute's counts are gone


def test_a_refused_post_does_no_work(clock, monkeypatch):
    ran = []
    monkeypatch.setattr(optimize, "run", lambda **k: ran.append(k) or {})
    monkeypatch.setitem(limits.POSTS, "post_optimize", 2)
    assert [ask(path="/api/optimize").status_code for _ in range(4)] == [200, 200, 429, 429] and len(ran) == 2


def test_many_plans_in_one_request_count_one_by_one(clock, monkeypatch):
    ran = []
    monkeypatch.setattr(optimize, "run_many", lambda plans: ran.append(plans) or {})
    monkeypatch.setitem(limits.POSTS, "post_optimize", 12)

    def many(body):
        return app.test_client().post("/api/optimize/many", json=body, headers={"Fly-Client-IP": "203.0.113.7"}).status_code
    assert [many({"plans": [{}] * n}) for n in (10, 0)] == [200, 200]  # 10, and an empty one is still a request
    assert ask(path="/api/optimize").status_code != 429  # the 12th, on the same count
    assert [many({"plans": [{}]}), ask(path="/api/optimize").status_code, len(ran)] == [429, 429, 2]
    clock[0] += 60
    assert [many(odd) for odd in ({"plans": "x" * 50}, {"plans": 5}, [1], {}, None)] == [400, 400, 400, 200, 200]  # one each


def test_one_address_has_one_request_worked_out_at_a_time(monkeypatch):
    started, finish = threading.Event(), threading.Event()
    monkeypatch.setattr(optimize, "run", lambda **k: started.set() or finish.wait(5) and {})
    monkeypatch.setattr(limits, "LONGEST_WAIT", .05)
    slow = threading.Thread(target=ask, kwargs={"path": "/api/optimize"})
    slow.start()
    assert started.wait(5)
    r = ask()
    assert err(r, 429) == "Still busy with earlier requests from your network. Wait 5 s and try again."
    assert r.headers["Retry-After"] == "5"
    assert ask("203.0.113.8").status_code == 403  # answered: someone else doesn't wait
    finish.set()
    slow.join()
    monkeypatch.setattr(optimize, "run", None)  # crashes when called
    assert [ask(path=p).status_code for p in ("/api/optimize", "/api/nope", "/api/reset")] == [500, 405, 403]  # each gave its turn back


def test_only_so_many_requests_are_worked_out_at_once_for_everyone(monkeypatch):
    started, finish = threading.Event(), threading.Event()
    monkeypatch.setattr(optimize, "run", lambda **k: started.set() or finish.wait(5) and {})
    monkeypatch.setattr(limits, "LONGEST_WAIT", .05)
    monkeypatch.setattr(limits, "_working", threading.Semaphore(1))
    slow = threading.Thread(target=ask, kwargs={"path": "/api/optimize"})
    slow.start()
    assert started.wait(5)
    r = ask("203.0.113.8")
    assert err(r, 429) == "The server is busy. Wait 5 s and try again."
    assert r.headers["Retry-After"] == "5"
    assert ask("203.0.113.8", "/").status_code == 405  # nothing to work out
    finish.set()
    slow.join()
    assert [ask(ip).status_code for ip in ("203.0.113.7", "203.0.113.8", "203.0.113.9")] == [403] * 3  # each gave its place back


def test_one_address_has_only_so_many_requests_in_at_a_time(monkeypatch):
    started, finish = threading.Event(), threading.Event()
    monkeypatch.setattr(optimize, "run", lambda **k: started.set() or finish.wait(5) and {})
    monkeypatch.setattr(limits, "AT_ONCE", 1)
    slow = threading.Thread(target=ask, kwargs={"path": "/api/optimize"})
    slow.start()
    assert started.wait(5)
    for path in ("/api/reset", "/", "/nope"):  # a page or a wrong address holds a thread too
        assert ask(path=path).headers["Retry-After"] == "5"
    assert ask("203.0.113.8").status_code == 403  # answered: someone else has their own seats
    finish.set()
    slow.join()
    assert [ask(path=p).status_code for p in ("/nope", "/", "/api/reset")] == [405, 405, 403]  # each gave its seat back


def test_a_slow_reader_keeps_its_seat_until_all_of_the_answer_is_sent(monkeypatch, tmp_path):
    (tmp_path / "index.html").write_text("x" * 100_000)
    monkeypatch.setattr(app, "static_folder", str(tmp_path))
    monkeypatch.setattr(limits, "AT_ONCE", 1)
    for path in ("/", "/api/decisions"):
        reading = app.test_client().get(path, headers={"Fly-Client-IP": "203.0.113.7"})
        assert (reading.status_code, ask().status_code, ask("203.0.113.8").status_code) == (200, 429, 403)
        reading.close()
        assert ask().status_code == 403


def test_moving_sliders_nonstop_stays_under_the_limits():
    changes = int(60 / 0.35)  # useSettled in frontend/src/useLoad.ts
    for route, each, load in (("post_optimize", 5, 15), ("post_cost_sweep", 2, 2), ("post_scenario", 1, 1), ("post_simulate", 1, 1)):
        assert changes * each + load <= limits.POSTS[route]
        assert sandbox.NEW_A_MINUTE * load <= limits.POSTS[route]  # everyone in an office opens the page in the same minute


@pytest.mark.parametrize("sent, who", [
    ("203.0.113.7", "203.0.113.7"), ("::ffff:203.0.113.7", "203.0.113.7"),
    ("2001:db8:1:2:3:4:5:6", "2001:db8:1::/48"), ("2001:db8:1:9::9", "2001:db8:1::/48"), ("2001:db8:2::9", "2001:db8:2::/48"),
    ("not an address", "127.0.0.1"), ("1.2.3.4, 5.6.7.8", "127.0.0.1"), ("", "127.0.0.1"), (None, "127.0.0.1")])
def test_who_is_asking(sent, who):
    with app.test_request_context(headers={"Fly-Client-IP": sent} if sent is not None else {}, environ_base={"REMOTE_ADDR": "127.0.0.1"}):
        assert limits.address() == who


def visit(n, ip="203.0.113.7"):
    return app.test_client().get("/api/decisions", headers={"X-Session": f"{n:032x}", "Fly-Client-IP": ip})


def test_one_address_makes_30_new_copies_a_minute(clock, monkeypatch):
    monkeypatch.setattr(sandbox, "_used", {})
    monkeypatch.setattr(sandbox, "MOST", 30)
    assert {visit(n).status_code for n in range(30)} == {200}
    r = visit(30)
    assert err(r, 429) == "Too many new copies of the shop from your network this minute. Wait 60 s and try again."
    assert r.headers["Retry-After"] == "60" and len(sandbox._used) == 30  # nobody made room for it
    assert {visit(n).status_code for n in range(30)} == {200}  # the ones there still work
    assert visit(31, "203.0.113.8").status_code == 200  # someone else
    clock[0] += 60
    assert visit(30).status_code == 200


def test_one_address_takes_over_a_quarter_of_an_hour_to_fill_every_place():
    assert sandbox.MOST == 500 and sandbox.MOST / sandbox.NEW_A_MINUTE > 15
