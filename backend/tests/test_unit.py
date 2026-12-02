"""Unit tests for the Finlytics backend: each test sends one input to a backend function or route and
checks the actual output against the expected output. Run with:  cd backend && python -m pytest tests -v
"""
from datetime import date

import database
from preprocessing import compute_financial_profile

THIS_MONTH = date.today().strftime("%Y-%m")
TODAY = date.today().strftime("%Y-%m-%d")


def next_month(month):
    year, mon = map(int, month.split("-"))
    return f"{year + mon // 12}-{mon % 12 + 1:02d}"


def error_of(response):
    return f'{response.status_code}: "{response.get_json().get("error")}"'


# ==========================================================
# Sign Up
# ==========================================================

def test_SU01_empty_fields(client, record):
    r = client.post("/register", json={"name": "", "email": "", "password": ""})
    record("SU-01", "Sign Up", "Submit the sign-up form with every field empty",
           "Name, email and password: (blank)", "Rejected: all fields are required",
           error_of(r), r.status_code == 400 and "required" in r.get_json()["error"])


def test_SU02_short_password(client, record):
    r = client.post("/register", json={"name": "Amy", "email": "amy@example.com", "password": "abc12"})
    record("SU-02", "Sign Up", "Sign up with a password shorter than 6 characters",
           "Password: abc12", "Rejected: password must be at least 6 characters",
           error_of(r), r.status_code == 400 and "6 characters" in r.get_json()["error"])


def test_SU03_valid_sign_up(client, record):
    r = client.post("/register", json={"name": "Amy", "email": "amy@example.com", "password": "Amy12345"})
    user = database.get_user_by_email("amy@example.com")
    ok = r.status_code == 200 and user is not None and not user["email_verified"]
    record("SU-03", "Sign Up", "Sign up with valid details",
           "Amy, amy@example.com, Amy12345", "Account created, not verified yet, verification link issued",
           f'{r.status_code}: account created, email_verified = {bool(user["email_verified"])}', ok)


def test_SU04_duplicate_email(client, record):
    r = client.post("/register", json={"name": "Amy", "email": "AMY@example.com", "password": "Amy12345"})
    record("SU-04", "Sign Up", "Sign up again with an email that is already registered (different capitals)",
           "AMY@example.com", "Rejected: an account with this email already exists",
           error_of(r), r.status_code == 409)


# ==========================================================
# Login
# ==========================================================

def test_LG01_unknown_email(client, record):
    r = client.post("/login", json={"email": "nobody@example.com", "password": "Amy12345"})
    record("LG-01", "Login", "Log in with an email that is not registered",
           "nobody@example.com", "Rejected: invalid email or password",
           error_of(r), r.status_code == 401 and r.get_json()["error"] == "Invalid email or password.")


def test_LG02_unverified_email(client, record):
    r = client.post("/login", json={"email": "amy@example.com", "password": "Amy12345"})
    record("LG-02", "Login", "Log in with the correct password before verifying the email",
           "amy@example.com / Amy12345", "Rejected: please verify your email first",
           error_of(r), r.status_code == 403 and r.get_json().get("email_unverified") is True)


def test_LG03_verified_login(client, record, verified_user):
    r = client.post("/login", json={"email": "tester@example.com", "password": "Test1234"})
    ok = r.status_code == 200 and r.get_json()["user_id"] == verified_user
    record("LG-03", "Login", "Log in with a verified account and the correct password",
           "tester@example.com / Test1234", "Logged in and the user's details returned",
           f"{r.status_code}: logged in as user {r.get_json().get('user_id')}", ok)


def test_LG04_wrong_password(client, record):
    r = client.post("/login", json={"email": "amy@example.com", "password": "Wrong999"})
    record("LG-04", "Login", "Log in with the wrong password",
           "amy@example.com / Wrong999", "Rejected, showing the attempts remaining",
           error_of(r), r.status_code == 401 and "2 attempts remaining" in r.get_json()["error"])


def test_LG05_lockout(client, record):
    client.post("/login", json={"email": "amy@example.com", "password": "Wrong999"})
    r = client.post("/login", json={"email": "amy@example.com", "password": "Wrong999"})
    record("LG-05", "Login", "Enter the wrong password three times in a row",
           "amy@example.com / Wrong999 (3rd attempt)", "Account locked for 15 minutes",
           error_of(r), r.status_code == 423)


def test_LG06_locked_correct_password(client, record):
    r = client.post("/login", json={"email": "amy@example.com", "password": "Amy12345"})
    record("LG-06", "Login", "Log in with the correct password while the account is locked",
           "amy@example.com / Amy12345", "Still rejected until the lock ends",
           error_of(r), r.status_code == 423 and "locked" in r.get_json()["error"])


# ==========================================================
# Manage Transactions
# ==========================================================

def _expense(uid, **overrides):
    body = {"user_id": uid, "expense_date": TODAY, "category": "Groceries",
            "description": "Weekly shopping", "amount": 50, "type": "Expense"}
    body.update(overrides)
    return body


def test_TR01_blank_amount(client, record, verified_user):
    r = client.post("/expenses", json=_expense(verified_user, amount=""))
    record("TR-01", "Manage Transactions", "Save an expense with the amount left blank",
           "Amount: (blank)", "Rejected: amount is required, nothing saved",
           error_of(r), r.status_code == 400)


def test_TR02_zero_amount(client, record, verified_user):
    r = client.post("/expenses", json=_expense(verified_user, amount=0))
    record("TR-02", "Manage Transactions", "Save an expense with an amount of zero",
           "Amount: 0", "Rejected: amount must be greater than 0",
           error_of(r), r.status_code == 400 and "greater than 0" in r.get_json()["error"])


def test_TR03_negative_amount(client, record, verified_user):
    r = client.post("/expenses", json=_expense(verified_user, amount=-50))
    record("TR-03", "Manage Transactions", "Save an expense with a negative amount",
           "Amount: -50", "Rejected: amount must be greater than 0",
           error_of(r), r.status_code == 400 and "greater than 0" in r.get_json()["error"])


def test_TR04_unknown_category(client, record, verified_user):
    r = client.post("/expenses", json=_expense(verified_user, category="Holiday"))
    record("TR-04", "Manage Transactions", "Save an expense with a category that does not exist",
           "Category: Holiday", "Rejected: unknown category",
           error_of(r), r.status_code == 400 and r.get_json()["error"] == "Unknown category.")


def test_TR05_valid_expense(client, record, verified_user):
    before = len(database.list_expenses(verified_user, THIS_MONTH))
    r = client.post("/expenses", json=_expense(verified_user))
    after = len(database.list_expenses(verified_user, THIS_MONTH))
    record("TR-05", "Manage Transactions", "Save a valid expense",
           "Groceries, RM50.00, today", "Saved and added to the month's list",
           f"{r.status_code}: saved (transactions this month {before} -> {after})",
           r.status_code == 200 and after == before + 1)


def test_TR06_repeat_every_month(client, record, verified_user):
    r = client.post("/expenses", json=_expense(verified_user, category="Utilities",
                                               description="Phone bill", amount=80,
                                               repeat_monthly=True))
    body = r.get_json()
    ok = (r.status_code == 200 and body.get("recurring_id") is not None
          and body.get("effective_from_month") == next_month(THIS_MONTH))
    record("TR-06", "Manage Transactions", "Save an expense with Repeat every month ticked",
           "Utilities, Phone bill, RM80.00, Repeat every month",
           "Saved, and an automatic monthly item starting next month",
           f"{r.status_code}: saved, automatic item {body.get('recurring_id')} from {body.get('effective_from_month')}", ok)


def test_TR07_edit_expense(client, record, verified_user):
    expense = database.list_expenses(verified_user, THIS_MONTH, category="Groceries")[0]
    r = client.put(f"/expenses/{expense['expense_id']}",
                   json=_expense(verified_user, amount=75))
    updated = [e for e in database.list_expenses(verified_user, THIS_MONTH)
               if e["expense_id"] == expense["expense_id"]][0]
    record("TR-07", "Manage Transactions", "Edit an expense's amount",
           "RM50.00 -> RM75.00", "Updated amount saved",
           f"{r.status_code}: amount is now RM{updated['amount']:.2f}",
           r.status_code == 200 and updated["amount"] == 75)


def test_TR08_delete_expense(client, record, verified_user):
    expense = database.list_expenses(verified_user, THIS_MONTH, category="Groceries")[0]
    r = client.delete(f"/expenses/{expense['expense_id']}?user_id={verified_user}")
    still_there = any(e["expense_id"] == expense["expense_id"]
                      for e in database.list_expenses(verified_user, THIS_MONTH))
    record("TR-08", "Manage Transactions", "Delete an expense",
           f"Expense ID {expense['expense_id']}", "Removed from the list",
           f"{r.status_code}: {'still listed' if still_there else 'removed'}",
           r.status_code == 200 and not still_there)


# ==========================================================
# Categories
# ==========================================================

def _category_id(client, uid, name):
    cats = client.get(f"/categories?user_id={uid}&type=Expense").get_json()["categories"]
    return next(c["category_id"] for c in cats if c["name"] == name)


def test_CA01_blank_name(client, record, verified_user):
    r = client.post("/categories", json={"user_id": verified_user, "type": "Expense", "name": "  ",
                                         "spending_type": "Discretionary"})
    record("CA-01", "Categories", "Create a category with a blank name",
           "Name: (spaces only)", "Rejected: category name is required",
           error_of(r), r.status_code == 400)


def test_CA02_create_category(client, record, verified_user):
    r = client.post("/categories", json={"user_id": verified_user, "type": "Expense", "name": "Gym",
                                         "spending_type": "Discretionary"})
    record("CA-02", "Categories", "Create a custom category",
           "Gym, Discretionary", "Created and available for transactions and budgets",
           f"{r.status_code}: created", r.status_code == 200)


def test_CA03_duplicate_category(client, record, verified_user):
    r = client.post("/categories", json={"user_id": verified_user, "type": "Expense", "name": "gym",
                                         "spending_type": "Discretionary"})
    record("CA-03", "Categories", "Create a category whose name already exists (different capitals)",
           "gym", "Rejected: a category with this name already exists",
           error_of(r), r.status_code == 409)


def test_CA04_rename_to_existing(client, record, verified_user):
    gym = _category_id(client, verified_user, "Gym")
    r = client.put(f"/categories/{gym}/name", json={"user_id": verified_user, "name": "Groceries"})
    record("CA-04", "Categories", "Rename a custom category to the name of another category",
           "Gym -> Groceries", "Rejected: a category with this name already exists",
           error_of(r), r.status_code == 409)


def test_CA05_delete_built_in(client, record, verified_user):
    groceries = _category_id(client, verified_user, "Groceries")
    r = client.delete(f"/categories/{groceries}?user_id={verified_user}")
    record("CA-05", "Categories", "Delete a built-in category",
           "Groceries", "Rejected: built-in categories cannot be deleted",
           error_of(r), r.status_code == 400 and "Built-in" in r.get_json()["error"])


# ==========================================================
# Manage Budgets
# ==========================================================

def test_BU01_negative_budget(client, record, verified_user):
    r = client.post("/budgets", json={"user_id": verified_user, "month": THIS_MONTH,
                                      "category": "Groceries", "budget_amount": -100})
    record("BU-01", "Manage Budgets", "Save a negative budget amount",
           "Groceries: -100", "Rejected: budget amount cannot be negative",
           error_of(r), r.status_code == 400 and "negative" in r.get_json()["error"])


def test_BU02_save_budget(client, record, verified_user):
    r = client.post("/budgets", json={"user_id": verified_user, "month": THIS_MONTH,
                                      "category": "Groceries", "budget_amount": 600})
    saved = database.get_budgets(verified_user, THIS_MONTH).get("Groceries")
    record("BU-02", "Manage Budgets", "Save a category budget for the month",
           f"Groceries: RM600.00, {THIS_MONTH}", "Saved for that month",
           f"{r.status_code}: Groceries budget = RM{saved:.2f}", r.status_code == 200 and saved == 600)


def test_BU03_clear_budget(client, record, verified_user):
    r = client.post("/budgets", json={"user_id": verified_user, "month": THIS_MONTH,
                                      "category": "Groceries", "budget_amount": 0})
    saved = database.get_budgets(verified_user, THIS_MONTH).get("Groceries", 0)
    record("BU-03", "Manage Budgets", "Clear a category's budget",
           "Groceries: 0", "Budget removed (no limit set)",
           f"{r.status_code}: Groceries budget = RM{saved:.2f}", r.status_code == 200 and saved == 0)


# ==========================================================
# Savings Goals
# ==========================================================

def _goal(uid, **overrides):
    body = {"user_id": uid, "name": "Laptop", "target_amount": 1000,
            "target_date": f"{date.today().year + 1}-06-30", "contribution_amount": 100,
            "contribution_frequency": "Monthly"}
    body.update(overrides)
    return body


def test_SG01_missing_name(client, record, verified_user):
    r = client.post("/savings-goals", json=_goal(verified_user, name=""))
    record("SG-01", "Savings Goals", "Create a goal without a name",
           "Name: (blank)", "Rejected: goal name is required", error_of(r), r.status_code == 400)


def test_SG02_zero_target(client, record, verified_user):
    r = client.post("/savings-goals", json=_goal(verified_user, target_amount=0))
    record("SG-02", "Savings Goals", "Create a goal with a target of zero",
           "Target: 0", "Rejected: target must be greater than 0", error_of(r), r.status_code == 400)


def test_SG03_create_goal(client, record, verified_user):
    r = client.post("/savings-goals", json=_goal(verified_user))
    record("SG-03", "Savings Goals", "Create a valid savings goal",
           "Laptop, target RM1,000.00, RM100.00 monthly", "Goal created as Active",
           f"{r.status_code}: goal {r.get_json().get('goal_id')} created", r.status_code == 200)


def _laptop(uid):
    return next(g for g in database.get_savings_goals(uid) if g["name"] == "Laptop")


def test_SG04_zero_contribution(client, record, verified_user):
    gid = _laptop(verified_user)["goal_id"]
    r = client.post(f"/savings-goals/{gid}/contribute", json={"user_id": verified_user, "amount": 0})
    record("SG-04", "Savings Goals", "Add money with an amount of zero",
           "Amount: 0", "Rejected: amount must be greater than 0", error_of(r), r.status_code == 400)


def test_SG05_add_money(client, record, verified_user):
    gid = _laptop(verified_user)["goal_id"]
    r = client.post(f"/savings-goals/{gid}/contribute", json={"user_id": verified_user, "amount": 300})
    goal = r.get_json()["goal"]
    record("SG-05", "Savings Goals", "Add money to an active goal",
           "Amount: RM300.00", "Contribution saved and progress updated",
           f"{r.status_code}: saved RM{goal['saved_amount']:.2f} of RM{goal['target_amount']:.2f}",
           r.status_code == 200 and goal["saved_amount"] == 300)


def test_SG06_paused_goal(client, record, verified_user):
    gid = _laptop(verified_user)["goal_id"]
    client.put(f"/savings-goals/{gid}/pause", json={"user_id": verified_user})
    r = client.post(f"/savings-goals/{gid}/contribute", json={"user_id": verified_user, "amount": 100})
    record("SG-06", "Savings Goals", "Pause the goal, then add money",
           "Amount: RM100.00 (goal paused)", "Rejected: resume the goal to add money",
           error_of(r), r.status_code == 400 and "paused" in r.get_json()["error"])


def test_SG07_reach_target(client, record, verified_user):
    gid = _laptop(verified_user)["goal_id"]
    client.put(f"/savings-goals/{gid}/resume", json={"user_id": verified_user})
    r = client.post(f"/savings-goals/{gid}/contribute", json={"user_id": verified_user, "amount": 700})
    goal = r.get_json()["goal"]
    record("SG-07", "Savings Goals", "Resume the goal and add enough money to reach the target",
           "Amount: RM700.00 (total RM1,000.00)", "Goal marked Completed",
           f"{r.status_code}: status = {goal['status']}", r.status_code == 200 and goal["status"] == "Completed")


# ==========================================================
# Automatic Monthly Items
# ==========================================================

def _item(uid, **overrides):
    body = {"user_id": uid, "type": "Expense", "category": "Rent", "description": "Room rent",
            "amount": 700, "day_of_month": 1}
    body.update(overrides)
    return body


def test_AM01_invalid_day(client, record, verified_user):
    r = client.post("/recurring-expenses", json=_item(verified_user, day_of_month=31))
    record("AM-01", "Automatic Monthly Items", "Add an automatic item on day 31",
           "Day: 31", "Rejected: day must be between 1 and 28", error_of(r), r.status_code == 400)


def test_AM02_zero_amount(client, record, verified_user):
    r = client.post("/recurring-expenses", json=_item(verified_user, amount=0))
    record("AM-02", "Automatic Monthly Items", "Add an automatic item with an amount of zero",
           "Amount: 0", "Rejected: amount must be greater than 0", error_of(r), r.status_code == 400)


def test_AM03_add_item(client, record, verified_user):
    r = client.post("/recurring-expenses", json=_item(verified_user))
    record("AM-03", "Automatic Monthly Items", "Add a valid automatic monthly expense",
           "Rent, Room rent, RM700.00, day 1", "Saved, starting from the next month it is due",
           f"{r.status_code}: starts {r.get_json().get('effective_from_month')}", r.status_code == 200)


def test_AM04_added_once_per_month(client, record, verified_user):
    # A bill that started this month on day 1, so this month's copy is due now
    database.add_recurring_expense(verified_user, "Utilities", "Internet", 120, 1, THIS_MONTH, "Expense")
    first = database.ensure_recurring_expenses_for_month(verified_user, THIS_MONTH)
    second = database.ensure_recurring_expenses_for_month(verified_user, THIS_MONTH)
    internet = [e for e in database.list_expenses(verified_user, THIS_MONTH, category="Utilities")
                if e["description"] == "Internet"]
    record("AM-04", "Automatic Monthly Items", "Open the month twice, so the automatic items are processed twice",
           f"Internet bill, RM120.00, day 1, month {THIS_MONTH}", "Added only once",
           f"Added {first} then {second}; Internet transactions this month: {len(internet)}",
           first == 1 and second == 0 and len(internet) == 1)


def test_AM05_future_month(client, record, verified_user):
    month = next_month(THIS_MONTH)
    added = database.ensure_recurring_expenses_for_month(verified_user, month)
    record("AM-05", "Automatic Monthly Items", "Process a future month before it starts",
           f"Month {month}", "Nothing added until the month and day arrive",
           f"Items added: {added}", added == 0)


# ==========================================================
# Financial Ratios (used by Monthly and Quick Analysis)
# ==========================================================

BASE = {"Income": 4000, "Desired_Savings": 300, "Rent": 1000, "Groceries": 500, "Transport": 200,
        "Utilities": 100, "Entertainment": 100, "Eating_Out": 100, "Miscellaneous": 0}


def test_FR01_no_income(record):
    try:
        compute_financial_profile({**BASE, "Income": 0})
        actual, ok = "No error", False
    except ValueError as error:
        actual, ok = f'ValueError: "{str(error)[:60]}..."', "No income" in str(error)
    record("FR-01", "Financial Ratios", "Calculate the ratios for a month with no income",
           "Income: 0", "Stopped with a message that no income is logged", actual, ok)


def test_FR02_ratios(record):
    p = compute_financial_profile(BASE)
    actual = (f"Savings Rate {p['Savings_Rate']:.4f}, Expense Ratio {p['Expense_Ratio']:.4f}, "
              f"Essential Spending Ratio {p['Essential_Spending_Ratio']:.4f}")
    ok = (round(p["Savings_Rate"], 4) == 0.075 and round(p["Expense_Ratio"], 4) == 0.5
          and round(p["Essential_Spending_Ratio"], 4) == 0.45)
    record("FR-02", "Financial Ratios", "Calculate the ratios for a normal month",
           "Income 4,000; savings target 300; expenses 2,000 (essential 1,800)",
           "Savings Rate 0.0750, Expense Ratio 0.5000, Essential Spending Ratio 0.4500", actual, ok)


def test_FR03_overspending(record):
    p = compute_financial_profile({**BASE, "Rent": 3500})
    record("FR-03", "Financial Ratios", "Calculate the ratios when spending is more than income",
           "Income 4,000; expenses 4,500", "Savings Rate 0 (no money left to save)",
           f"Savings Rate {p['Savings_Rate']:.4f}, Expense Ratio {p['Expense_Ratio']:.4f}",
           p["Savings_Rate"] == 0)
