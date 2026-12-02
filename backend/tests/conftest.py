"""Test setup: a throwaway SQLite database and a small Flask app with the blueprints being tested.

The real app.py loads the trained TabPFN model when it starts, so the tests build their own app
with only the blueprints they need. Nothing touches finance.db and no emails are sent.
"""
import json
import os
import sys
import tempfile

import pytest

# Never send real emails from a test run, even if backend/.env has mail settings.
os.environ["MAIL_USERNAME"] = ""
os.environ["MAIL_PASSWORD"] = ""
os.environ["REMINDER_SCHEDULER"] = "0"

BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, BACKEND_DIR)

import database  # noqa: E402

_tmp_dir = tempfile.mkdtemp(prefix="finlytics_test_")
database.DATABASE_PATH = os.path.join(_tmp_dir, "test_finance.db")
database.create_tables()

from flask import Flask  # noqa: E402

from auth import auth_bp  # noqa: E402
from budgets import budgets_bp  # noqa: E402
from categories import categories_bp  # noqa: E402
from email_verification import email_verification_bp  # noqa: E402
from expenses import expenses_bp  # noqa: E402
from savings_goals import savings_goals_bp  # noqa: E402
from settings import settings_bp  # noqa: E402

RESULTS = []
RESULTS_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "unit_test_results.json")


@pytest.fixture(scope="session")
def client():
    app = Flask(__name__)
    for blueprint in (auth_bp, budgets_bp, categories_bp, email_verification_bp,
                      expenses_bp, savings_goals_bp, settings_bp):
        app.register_blueprint(blueprint)
    app.config["TESTING"] = True
    return app.test_client()


@pytest.fixture(scope="session")
def verified_user(client):
    """A registered user whose email has been verified, so the protected routes accept them."""
    response = client.post("/register", json={
        "name": "Test User", "email": "tester@example.com", "password": "Test1234"
    })
    token = response.get_json()["verify_link"].split("token=")[1]
    client.post("/verify-email", json={"token": token})
    user = database.get_user_by_email("tester@example.com")
    return user["user_id"]


@pytest.fixture
def record():
    """Saves each case's procedure, test data, expected and actual output for the report tables."""
    def _record(case_id, module, procedure, test_data, expected, actual, passed):
        RESULTS.append({
            "id": case_id, "module": module, "procedure": procedure, "test_data": test_data,
            "expected": expected, "actual": actual, "status": "Pass" if passed else "Fail"
        })
        assert passed, f"{case_id}: expected {expected!r}, got {actual!r}"
    return _record


def pytest_sessionfinish(session, exitstatus):
    with open(RESULTS_PATH, "w", encoding="utf-8") as f:
        json.dump(sorted(RESULTS, key=lambda r: r["id"]), f, indent=1, ensure_ascii=False)
