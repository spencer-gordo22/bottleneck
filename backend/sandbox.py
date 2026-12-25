"""Every visitor gets their own copy of the shop: a session id -> its own sqlite file, copied from the seed on first use.

The files sit next to the seed in the app's temp folder, so they are gone when the app stops.
"""
import re
import secrets
import shutil
import threading
import time
from collections import deque

import db as dbmod
import limits
from errors import ApiError

ID = re.compile(r"[0-9a-f]{32,64}")  # lowercase only: on some disks "A.db" and "a.db" are the same file
IDLE_SECONDS = 60 * 60  # a copy nobody used for this long is deleted
MOST = 500  # copies at once; past that the one used longest ago makes room
NEW_A_MINUTE = 30  # from one address: a team on one office wifi. one that never stops fills all of MOST in about 17 minutes
clock = time.monotonic
_used = {}  # each copy -> when it was last used, longest ago first
_dropped = deque(maxlen=5000)  # copies deleted below; one too old to be in here is put down to a restart
_lock = threading.Lock()  # a page's first requests arrive together; one of them makes the copy


def _drop_oldest():
    path = next(iter(_used))
    del _used[path]
    _dropped.append(path)
    path.unlink(missing_ok=True)


def path_for(session, known=False, who=None):
    """This session's own db. The id becomes a file name, so anything but a plain random id is turned away.

    A known one had a copy before. If that is gone the visitor is told, not moved to a new shop unseen.
    who = the address asking, which can only make so many new ones a minute.
    """
    if not isinstance(session, str) or not ID.fullmatch(session):
        raise ApiError("X-Session must be 32 to 64 characters, 0-9 and a-f")
    path = dbmod.SEED.with_name(f"{session}.db")
    with _lock:
        now = clock()
        while _used and now - next(iter(_used.values())) > IDLE_SECONDS:
            _drop_oldest()
        if known and not path.exists():
            raise ApiError("Your copy was reset to free up space." if path in _dropped else
                           "Your copy was reset when the server restarted.", 404, unknown_session=True)
        if not path.exists():
            limits.count(who, "copies", NEW_A_MINUTE, "new copies of the shop")  # before one makes room
        if path not in _used and len(_used) >= MOST:
            _drop_oldest()
        if not path.exists():
            shutil.copyfile(dbmod.SEED, path)
        _used.pop(path, None)
        _used[path] = now  # back in at the end
    return path


def throwaway():
    """A copy for one request without a session id, e.g. from curl. The caller deletes it."""
    path = dbmod.SEED.with_name(f"once-{secrets.token_hex(16)}.db")
    shutil.copyfile(dbmod.SEED, path)
    return path
