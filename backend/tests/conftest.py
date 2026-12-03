"""White-box test setup.

The tests call the backend functions and routes directly with a throwaway SQLite database, so
finance.db is never touched and no emails are sent. The trained model is not loaded. The
recommendation reference values (recommendation_reference.pkl, saved by the notebook) are replaced
with fixed test values so that every path of the recommendation logic can be reached on purpose.
"""
import copy
import json
import os
import sys
import tempfile

import joblib
import pytest

os.environ["MAIL_USERNAME"] = ""
os.environ["MAIL_PASSWORD"] = ""
os.environ["REMINDER_SCHEDULER"] = "0"

BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, BACKEND_DIR)


def _band(q25, q75):
    return {"q25": q25, "median": round((q25 + q75) / 2, 4), "q75": q75}


# Fixed test reference values (share of income) used instead of recommendation_reference.pkl
TEST_REFERENCE = {
    "Savings_Rate": _band(0.067, 0.116),
    "Expense_Ratio": _band(0.70, 0.85),
    "Essential_Spending_Ratio": _band(0.50, 0.65),
    "Rent_Ratio": _band(0.20, 0.30),
    "Groceries_Ratio": _band(0.10, 0.15),
    "Transport_Ratio": _band(0.05, 0.08),
    "Utilities_Ratio": _band(0.04, 0.07),
    "EatingOut_Ratio": _band(0.03, 0.06),
    "Entertainment_Ratio": _band(0.03, 0.06),
    "Healthcare_Ratio": _band(0.03, 0.06),
    "Education_Ratio": _band(0.05, 0.10),
    "Insurance_Ratio": _band(0.02, 0.04),
    "Loan_Repayment_Ratio": _band(0.08, 0.15),
    "Miscellaneous_Ratio": _band(0.02, 0.05),
}

_real_joblib_load = joblib.load


def _joblib_load(path, *args, **kwargs):
    if str(path).endswith("recommendation_reference.pkl"):
        return copy.deepcopy(TEST_REFERENCE)
    return _real_joblib_load(path, *args, **kwargs)


joblib.load = _joblib_load

import database  # noqa: E402

database.DATABASE_PATH = os.path.join(tempfile.mkdtemp(prefix="finlytics_wb_"), "test_finance.db")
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
RESULTS_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "whitebox_results.json")


@pytest.fixture(scope="session")
def client():
    app = Flask(__name__)
    for blueprint in (auth_bp, budgets_bp, categories_bp, email_verification_bp,
                      expenses_bp, savings_goals_bp, settings_bp):
        app.register_blueprint(blueprint)
    app.config["TESTING"] = True
    return app.test_client()


def _make_verified_user(client, email):
    response = client.post("/register", json={"name": "Tester", "email": email, "password": "Test1234"})
    token = response.get_json()["verify_link"].split("token=")[1]
    client.post("/verify-email", json={"token": token})
    return database.get_user_by_email(email)["user_id"]


@pytest.fixture(scope="session")
def user(client):
    return _make_verified_user(client, "whitebox@example.com")


@pytest.fixture(scope="session")
def make_user(client):
    return lambda email: _make_verified_user(client, email)


@pytest.fixture
def record():
    def _record(case_id, file, function, path, test_input, expected, actual, passed):
        RESULTS.append({"id": case_id, "file": file, "function": function, "path": path,
                        "input": test_input, "expected": expected, "actual": actual,
                        "status": "Pass" if passed else "Fail"})
        assert passed, f"{case_id}: expected {expected!r}, got {actual!r}"
    return _record


def pytest_sessionfinish(session, exitstatus):
    with open(RESULTS_PATH, "w", encoding="utf-8") as f:
        json.dump(RESULTS, f, indent=1, ensure_ascii=False)
