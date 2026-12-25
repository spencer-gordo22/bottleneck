"""Every visitor gets their own copy of the shop: a session id -> its own sqlite file, copied from the seed on first use.

The files sit next to the seed in the app's temp folder, so they are gone when the app stops.
"""
import re
import shutil
import threading

import db as dbmod
from errors import ApiError

ID = re.compile(r"[0-9a-f]{32,64}")  # lowercase only: on some disks "A.db" and "a.db" are the same file
_lock = threading.Lock()  # a page's first requests arrive together; one of them makes the copy


def path_for(session):
    """This session's own db. The id becomes a file name, so anything but a plain random id is turned away."""
    if not isinstance(session, str) or not ID.fullmatch(session):
        raise ApiError("X-Session must be 32 to 64 characters, 0-9 and a-f")
    path = dbmod.SEED.with_name(f"{session}.db")
    with _lock:
        if not path.exists():
            shutil.copyfile(dbmod.SEED, path)
    return path
