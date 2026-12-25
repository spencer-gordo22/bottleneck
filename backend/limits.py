"""How much one address may ask for in a minute, so one visitor or script can't use up the server for everyone."""
import ipaddress
import math
import threading
import time
from collections import Counter

from flask import request
from werkzeug.exceptions import TooManyRequests

# posts a minute to one route. the page waits 0.35 s for a slider to rest (useSettled), so it sees at most 171 changes a
# minute. each asks optimize 4 times, sweep twice at most and scenario once; loading the page asks 14, 2 and 1 more
POSTS = {"post_optimize": 700, "post_cost_sweep": 350, "post_scenario": 180}
OTHER_POSTS = 60
clock = time.monotonic
_counts = Counter()  # this minute's only, so it can't grow without end
_minute = None
_lock = threading.Lock()


def address():
    """Who is asking. On fly everyone comes through its proxy, which writes Fly-Client-IP over whatever was sent."""
    try:
        ip = ipaddress.ip_address(request.headers.get("Fly-Client-IP") or request.remote_addr)
    except ValueError:
        return request.remote_addr
    ip = getattr(ip, "ipv4_mapped", None) or ip
    return str(ip if ip.version == 4 else ipaddress.ip_network((ip, 64), strict=False))  # one home has a whole /64


def count(who, what, most, words):
    """Clock minutes: right around the turn of one, twice as many can get through."""
    global _minute
    with _lock:
        now = clock()
        if now // 60 != _minute:
            _counts.clear()
            _minute = now // 60
        _counts[who, what] += 1
        if _counts[who, what] > most:
            left = math.ceil(60 - now % 60)
            raise TooManyRequests(f"Too many {words} from your network this minute. Wait {left} s and try again.", retry_after=left)
