"""How much one address may ask for in a minute, so one visitor or script can't use up the server for everyone."""
import ipaddress
import math
import threading
import time
import weakref
from collections import Counter

from flask import request
from werkzeug.exceptions import TooManyRequests

# posts a minute to one route; for optimize, best plans a minute, alone or many in one post. the page waits 0.35 s for a
# change to settle (useSettled), so it sees at most 171 changes a minute. each asks for 5 best plans, sweep twice at most,
# scenario or simulate once; loading the page and opening everything on it asks for 15, 2, 1 and 1 more
POSTS = {"post_optimize": 870, "post_cost_sweep": 350, "post_scenario": 180, "post_simulate": 180}
OTHER_POSTS = 60
clock = time.monotonic
_counts = Counter()  # this minute's only, so it can't grow without end
_minute = None
_lock = threading.Lock()
BUSY = "Still busy with earlier requests from your network. Wait 5 s and try again."
LONGEST_WAIT = 20  # s behind this address's other requests. without an end, the waiting ones could pile up and fill the memory
_turns = weakref.WeakValueDictionary()  # address -> its lock, gone when nobody holds it or waits for it
WORKING = 2  # requests worked out at once. python does one at a time, and with 50 in hand going from one to the next costs 10 times the work
_working = threading.Semaphore(WORKING)
AT_ONCE = 350  # requests of one address in here at a time, waiting ones too. an office of 30 opening the page has up to 240, 8 each
_seats = weakref.WeakValueDictionary()  # address -> its free seats, like _turns


def address():
    """Who is asking. On fly everyone comes through its proxy, which writes Fly-Client-IP over whatever was sent."""
    try:
        ip = ipaddress.ip_address(request.headers.get("Fly-Client-IP") or request.remote_addr)
    except ValueError:
        return request.remote_addr
    ip = getattr(ip, "ipv4_mapped", None) or ip
    return str(ip if ip.version == 4 else ipaddress.ip_network((ip, 48), strict=False))  # one owner can have a whole /48


def seat(who):
    """A place for one request, so one address can't take every thread. The caller releases it."""
    with _lock:
        s = _seats.setdefault(who, threading.Semaphore(AT_ONCE))
    if not s.acquire(blocking=False):
        raise TooManyRequests(BUSY, retry_after=5)
    return s


def turn(who):
    """Waits until nothing else is being worked out for this address. The caller releases it: whatever one address asks for,
    everyone else's requests get their share of the server."""
    with _lock:
        t = _turns.setdefault(who, threading.Lock())
    if not t.acquire(timeout=LONGEST_WAIT):
        raise TooManyRequests(BUSY, retry_after=5)
    return t


def work():
    """Waits until fewer than WORKING are being worked out, for everyone together. The caller releases it."""
    if not _working.acquire(timeout=LONGEST_WAIT):
        raise TooManyRequests("The server is busy. Wait 5 s and try again.", retry_after=5)
    return _working


def count(who, what, most, words, n=1):
    """Clock minutes: right around the turn of one, twice as many can get through."""
    global _minute
    with _lock:
        now = clock()
        if now // 60 != _minute:
            _counts.clear()
            _minute = now // 60
        _counts[who, what] += n
        if _counts[who, what] > most:
            left = math.ceil(60 - now % 60)
            raise TooManyRequests(f"Too many {words} from your network this minute. Wait {left} s and try again.", retry_after=left)
