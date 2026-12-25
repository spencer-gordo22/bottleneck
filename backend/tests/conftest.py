"""Route tests act as one visitor, whose copy of the shop is the db the test sets up."""
import sys
from pathlib import Path

import pytest
from flask.testing import FlaskClient

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import db as dbmod  # noqa: E402
import limits  # noqa: E402
from app import app  # noqa: E402

SESSION = "5e55" * 8


class Visitor(FlaskClient):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.environ_base["HTTP_X_SESSION"] = SESSION


@pytest.fixture(autouse=True)
def one_visitor(tmp_path, monkeypatch):
    monkeypatch.setattr(dbmod, "SEED", tmp_path / f"{SESSION}.db")
    monkeypatch.setattr(app, "test_client_class", Visitor)
    limits._counts.clear()
