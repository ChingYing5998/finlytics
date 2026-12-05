"""White-box tests for Finlytics.

Each test is designed from the source code, so that every decision (if / elif / else) in the chosen
functions is taken at least once, and boundary values sit exactly on each comparison.
Case IDs: WB-PP preprocessing.py, WB-RC recommendation.py, WB-EX expenses.py, WB-SG savings_goals.py,
WB-BU budgets.py, WB-AM database.py (automatic monthly items), WB-LG auth.py, WB-CA categories.py,
WB-ST settings.py.
"""
from datetime import date, datetime, timedelta

import pytest

import database
import recommendation as rc
from preprocessing import compute_financial_profile

PP, RC = "preprocessing.py", "recommendation.py"


def profile(**overrides):
    """Monthly figures (RM) for a user earning RM10,000; any field can be overridden."""
    data = {"Income": 10000, "Desired_Savings": 1000, "Rent": 2500, "Groceries": 1200,
            "Transport": 600, "Utilities": 500, "Entertainment": 400, "Eating_Out": 400}
    data.update(overrides)
    return compute_financial_profile(data)


def plan_row(plan, category):
    return next((row for row in plan["categories"] if row["category"] == category), None)


# ==========================================================
# preprocessing.py - compute_financial_profile()
# ==========================================================

def test_pp_income_zero(record):
    try:
        profile(Income=0)
        actual = "No error"
    except ValueError:
        actual = "ValueError raised"
    record("WB-PP-01", PP, "compute_financial_profile", "income <= 0 (True)",
           "Income = 0", "ValueError raised", actual, actual == "ValueError raised")


def test_pp_surplus_covers_target(record):
    p = profile(Income=5000, Desired_Savings=1000, Rent=1500, Groceries=800, Transport=300,
                Utilities=200, Entertainment=100, Eating_Out=100)
    actual = f"Affordable {p['Affordable_Savings']:.0f}, capped {p['Savings_Capped']}, shortfall {p['Plan_Shortfall']:.0f}"
    expected = "Affordable 1000, capped False, shortfall 0"
    record("WB-PP-02", PP, "compute_financial_profile", "income - expenses >= desired savings",
           "Income 5000, expenses 3000, savings 1000", expected, actual, actual == expected)


def test_pp_surplus_below_target(record):
    p = profile(Income=5000, Desired_Savings=1000, Rent=2000, Groceries=1000, Transport=600,
                Utilities=400, Entertainment=300, Eating_Out=200)
    actual = f"Affordable {p['Affordable_Savings']:.0f}, capped {p['Savings_Capped']}, shortfall {p['Plan_Shortfall']:.0f}"
    expected = "Affordable 500, capped True, shortfall 500"
    record("WB-PP-03", PP, "compute_financial_profile", "0 < income - expenses < desired savings",
           "Income 5000, expenses 4500, savings 1000", expected, actual, actual == expected)


def test_pp_spending_above_income(record):
    p = profile(Income=3000, Desired_Savings=500, Rent=2000, Groceries=800, Transport=300,
                Utilities=200, Entertainment=100, Eating_Out=100)
    actual = f"Affordable {p['Affordable_Savings']:.0f}, savings rate {p['Savings_Rate']:.2f}, shortfall {p['Plan_Shortfall']:.0f}"
    expected = "Affordable 0, savings rate 0.00, shortfall 1000"
    record("WB-PP-04", PP, "compute_financial_profile", "income - expenses < 0 (floored at 0)",
           "Income 3000, expenses 3500, savings 500", expected, actual, actual == expected)


def test_pp_optional_fields_missing(record):
    p = profile()
    actual = f"Misc {p['Miscellaneous']:.0f}, commitments {p['Healthcare'] + p['Education'] + p['Insurance'] + p['Loan_Repayment']:.0f}"
    expected = "Misc 0, commitments 0"
    record("WB-PP-05", PP, "compute_financial_profile", "optional fields not given (default 0)",
           "No Miscellaneous or commitment fields", expected, actual, actual == expected)


def test_pp_commitments_counted_as_essential(record):
    p = profile(Rent=2000, Groceries=1000, Transport=500, Utilities=500, Healthcare=300,
                Education=200, Insurance=200, Loan_Repayment=800)
    actual = f"Essential ratio {p['Essential_Spending_Ratio']:.2f}, expense ratio {p['Expense_Ratio']:.2f}"
    expected = "Essential ratio 0.55, expense ratio 0.63"
    record("WB-PP-06", PP, "compute_financial_profile", "commitments added to essential spending",
           "Rent 2000, Groceries 1000, Transport 500, Utilities 500, commitments 1500, lifestyle 800",
           expected, actual, actual == expected)


# ==========================================================
# recommendation.py - determine_level()
# ==========================================================

@pytest.mark.parametrize("case_id, value, path, expected", [
    ("WB-RC-01", 0.15, "value < q25", "Low"),
    ("WB-RC-02", 0.35, "value > q75", "High"),
    ("WB-RC-03", 0.25, "q25 <= value <= q75", "Typical"),
    ("WB-RC-04", 0.20, "value = q25 (boundary)", "Typical"),
    ("WB-RC-05", 0.30, "value = q75 (boundary)", "Typical"),
], ids=["WB-RC-01", "WB-RC-02", "WB-RC-03", "WB-RC-04", "WB-RC-05"])
def test_rc_determine_level(record, case_id, value, path, expected):
    actual = rc.determine_level("Rent_Ratio", value)
    record(case_id, RC, "determine_level", path, f"Rent ratio {value} (range 0.20-0.30)",
           expected, actual, actual == expected)


# ==========================================================
# recommendation.py - build_spending_plan()
# ==========================================================

def test_rc_essential_high_review(record):
    row = plan_row(rc.build_spending_plan(profile(Rent=3500)), "Rent")
    actual = f"{row['status']}, suggested {row['suggested_amount']:.0f}"
    expected = "Review, suggested 3500"
    record("WB-RC-06", RC, "build_spending_plan", "level High and essential",
           "Rent 3500 of 10000 (35%)", expected, actual, actual == expected)


def test_rc_discretionary_high_reduce(record):
    row = plan_row(rc.build_spending_plan(profile(Eating_Out=1000)), "Eating_Out")
    actual = f"{row['status']}, suggested {row['suggested_amount']:.0f}, redirected {row['redirected_amount']:.0f}"
    expected = "Reduce, suggested 750, redirected 250"
    record("WB-RC-07", RC, "build_spending_plan", "level High and not essential",
           "Eating out 1000 of 10000 (10%)", expected, actual, actual == expected)


def test_rc_typical_maintain(record):
    row = plan_row(rc.build_spending_plan(profile()), "Groceries")
    actual = f"{row['status']}, suggested {row['suggested_amount']:.0f}"
    expected = "Maintain, suggested 1200"
    record("WB-RC-08", RC, "build_spending_plan", "level not High",
           "Groceries 1200 of 10000 (12%)", expected, actual, actual == expected)


def test_rc_commitment_zero_skipped(record):
    row = plan_row(rc.build_spending_plan(profile()), "Insurance")
    actual = "Row shown" if row else "No row"
    record("WB-RC-09", RC, "build_spending_plan", "commitment amount <= 0 (skipped)",
           "Insurance 0", "No row", actual, actual == "No row")


def test_rc_commitment_high_review(record):
    row = plan_row(rc.build_spending_plan(profile(Loan_Repayment=2000)), "Loan_Repayment")
    actual = f"{row['level']}, {row['status']}"
    record("WB-RC-10", RC, "build_spending_plan", "commitment > q75",
           "Loan repayment 2000 of 10000 (20%)", "High, Review", actual, actual == "High, Review")


def test_rc_commitment_low_maintain(record):
    row = plan_row(rc.build_spending_plan(profile(Insurance=100)), "Insurance")
    actual = f"{row['level']}, {row['status']}"
    record("WB-RC-11", RC, "build_spending_plan", "commitment < q25",
           "Insurance 100 of 10000 (1%)", "Low, Maintain", actual, actual == "Low, Maintain")


def test_rc_commitment_typical(record):
    row = plan_row(rc.build_spending_plan(profile(Healthcare=400)), "Healthcare")
    actual = f"{row['level']}, {row['status']}"
    record("WB-RC-12", RC, "build_spending_plan", "q25 <= commitment <= q75",
           "Healthcare 400 of 10000 (4%)", "Typical, Maintain", actual, actual == "Typical, Maintain")


def test_rc_misc_high_with_discretionary_part(record):
    breakdown = [{"category": "Travel", "amount": 600, "spending_type": "Discretionary"},
                 {"category": "Pet food", "amount": 200, "spending_type": "Essential"}]
    row = plan_row(rc.build_spending_plan(profile(Miscellaneous=800), breakdown), "Miscellaneous")
    actual = f"{row['status']}, redirected {row['redirected_amount']:.0f}, suggested {row['suggested_amount']:.0f}"
    expected = "Reduce, redirected 150, suggested 650"
    record("WB-RC-13", RC, "build_spending_plan", "Misc High and cuttable amount > 0",
           "Travel 600 (Discretionary) + Pet food 200 (Essential)", expected, actual, actual == expected)


def test_rc_misc_high_all_essential(record):
    breakdown = [{"category": "Pet food", "amount": 800, "spending_type": "Essential"}]
    row = plan_row(rc.build_spending_plan(profile(Miscellaneous=800), breakdown), "Miscellaneous")
    actual = f"{row['status']}, redirected {row['redirected_amount']:.0f}"
    record("WB-RC-14", RC, "build_spending_plan", "Misc High and cuttable amount = 0",
           "Pet food 800 (Essential)", "Review, redirected 0", actual, actual == "Review, redirected 0")


def test_rc_misc_high_no_breakdown(record):
    row = plan_row(rc.build_spending_plan(profile(Miscellaneous=800)), "Miscellaneous")
    actual = f"{row['status']}, redirected {row['redirected_amount']:.0f}"
    record("WB-RC-15", RC, "build_spending_plan", "Misc High, no breakdown (one cuttable part)",
           "Other spending 800, no breakdown", "Reduce, redirected 200", actual,
           actual == "Reduce, redirected 200")


def test_rc_misc_typical(record):
    row = plan_row(rc.build_spending_plan(profile(Miscellaneous=300)), "Miscellaneous")
    actual = f"{row['level']}, {row['status']}"
    record("WB-RC-16", RC, "build_spending_plan", "q25 <= Misc <= q75",
           "Other spending 300 of 10000 (3%)", "Typical, Maintain", actual, actual == "Typical, Maintain")


def test_rc_misc_low(record):
    row = plan_row(rc.build_spending_plan(profile(Miscellaneous=100)), "Miscellaneous")
    actual = f"{row['level']}, {row['status']}"
    record("WB-RC-17", RC, "build_spending_plan", "Misc < q25",
           "Other spending 100 of 10000 (1%)", "Low, Maintain", actual, actual == "Low, Maintain")


def test_rc_misc_zero_skipped(record):
    row = plan_row(rc.build_spending_plan(profile()), "Miscellaneous")
    actual = "Row shown" if row else "No row"
    record("WB-RC-18", RC, "build_spending_plan", "Misc amount = 0 (skipped)",
           "Other spending 0", "No row", actual, actual == "No row")


def test_rc_suggested_savings_adds_redirected(record):
    plan = rc.build_spending_plan(profile(Eating_Out=1000))
    actual = f"Suggested savings {plan['savings']['suggested_amount']:.0f}"
    expected = "Suggested savings 1250"
    record("WB-RC-19", RC, "build_spending_plan", "desired + redirected fits in income",
           "Savings 1000, eating out 1000 (250 redirected)", expected, actual, actual == expected)


def test_rc_suggested_savings_capped(record):
    plan = rc.build_spending_plan(profile(Income=3000, Desired_Savings=500, Rent=2000, Groceries=800,
                                          Transport=300, Utilities=200, Entertainment=100,
                                          Eating_Out=100))
    actual = f"Suggested savings {plan['savings']['suggested_amount']:.0f}"
    expected = "Suggested savings 0"
    record("WB-RC-20", RC, "build_spending_plan", "suggested spending > income (capped at 0)",
           "Income 3000, spending 3500, savings 500", expected, actual, actual == expected)


# ==========================================================
# recommendation.py - generate_recommendations()
# ==========================================================

def recs(p, behaviour="Moderate", shap=None):
    return rc.generate_recommendations(behaviour, p, shap)


def has(messages, text):
    return any(text in message for message in messages)


def test_rc_capped_with_some_savings(record):
    messages = recs(profile(Income=5000, Desired_Savings=1000, Rent=2000, Groceries=1000,
                            Transport=600, Utilities=400, Entertainment=300, Eating_Out=200))
    actual = "Capped message (amount left) first" if messages[0].startswith("After your spending") else messages[0][:40]
    record("WB-RC-21", RC, "generate_recommendations", "Savings_Capped and affordable > 0",
           "Income 5000, spending 4500, savings 1000", "Capped message (amount left) first",
           actual, actual == "Capped message (amount left) first")


def test_rc_capped_with_nothing_left(record):
    messages = recs(profile(Income=3000, Desired_Savings=500, Rent=2000, Groceries=800,
                            Transport=300, Utilities=200, Entertainment=100, Eating_Out=100))
    actual = "Capped message (nothing left) first" if "is already more than your income" in messages[0] else messages[0][:40]
    record("WB-RC-22", RC, "generate_recommendations", "Savings_Capped and affordable = 0",
           "Income 3000, spending 3500, savings 500", "Capped message (nothing left) first",
           actual, actual == "Capped message (nothing left) first")


@pytest.mark.parametrize("case_id, savings, path, text, expected", [
    ("WB-RC-23", 1500, "savings level High", "is above", "Above-range savings message"),
    ("WB-RC-24", 500, "savings level Low", "Increasing your monthly savings by about RM170.00",
     "Below-range message with RM170.00 gap"),
    ("WB-RC-25", 1000, "savings level Typical", "sits within", "Within-range savings message"),
], ids=["WB-RC-23", "WB-RC-24", "WB-RC-25"])
def test_rc_savings_levels(record, case_id, savings, path, text, expected):
    messages = recs(profile(Desired_Savings=savings))
    actual = expected if has(messages, text) else "Message not found"
    record(case_id, RC, "generate_recommendations", path, f"Savings {savings} of 10000",
           expected, actual, actual == expected)


def test_rc_lifestyle_high_sorted(record):
    messages = recs(profile(Entertainment=800, Eating_Out=1200))
    lifestyle = [m for m in messages if "is taking up" in m]
    actual = " then ".join(m.split(" is taking")[0] for m in lifestyle)
    expected = "Eating Out then Entertainment"
    record("WB-RC-26", RC, "generate_recommendations", "both lifestyle High, sorted by saving",
           "Entertainment 800 (save 200), eating out 1200 (save 600)", expected, actual, actual == expected)


def test_rc_lifestyle_typical(record):
    messages = recs(profile())
    actual = "No lifestyle message" if not has(messages, "is taking up") else "Lifestyle message shown"
    record("WB-RC-27", RC, "generate_recommendations", "lifestyle level not High",
           "Entertainment 400, eating out 400", "No lifestyle message", actual,
           actual == "No lifestyle message")


def test_rc_essential_high(record):
    messages = recs(profile(Rent=4000, Groceries=1500, Transport=800, Utilities=700))
    actual = "Essential High message" if has(messages, "Essential expenses account for") else "Not found"
    record("WB-RC-28", RC, "generate_recommendations", "essential level High",
           "Essential 7000 of 10000 (70%)", "Essential High message", actual,
           actual == "Essential High message")


def test_rc_essential_low(record):
    messages = recs(profile())
    actual = "Essential Low message" if has(messages, "Essential expenses only take up") else "Not found"
    record("WB-RC-29", RC, "generate_recommendations", "essential level Low",
           "Essential 4800 of 10000 (48%)", "Essential Low message", actual,
           actual == "Essential Low message")


def test_rc_essential_typical(record):
    messages = recs(profile(Rent=3000, Groceries=1500))
    actual = "No essential message" if not has(messages, "Essential expenses") else "Essential message shown"
    record("WB-RC-30", RC, "generate_recommendations", "essential level Typical",
           "Essential 5600 of 10000 (56%)", "No essential message", actual,
           actual == "No essential message")


def test_rc_overall_expense_message(record):
    messages = recs(profile(Entertainment=500, Eating_Out=500, Miscellaneous=3800))
    actual = "Overall spending message" if has(messages, "Your spending on essentials") else "Not found"
    record("WB-RC-31", RC, "generate_recommendations",
           "expense High, no lifestyle High, essential not High (all True)",
           "Expense ratio 96%, essential 48%, lifestyle typical", "Overall spending message",
           actual, actual == "Overall spending message")


def test_rc_overall_hidden_when_essential_high(record):
    messages = recs(profile(Rent=4000, Groceries=1500, Transport=800, Utilities=700,
                            Entertainment=500, Eating_Out=500, Miscellaneous=1000))
    actual = "No overall message" if not has(messages, "Your spending on essentials") else "Overall message shown"
    record("WB-RC-32", RC, "generate_recommendations", "expense High but essential High (False)",
           "Expense ratio 90%, essential 70%", "No overall message", actual,
           actual == "No overall message")


def test_rc_closing_message(record):
    messages = recs(profile(), behaviour="Healthy")
    actual = "Healthy closing message last" if "classified as Healthy" in messages[-1] else messages[-1][:40]
    record("WB-RC-33", RC, "generate_recommendations", "behaviour in closing messages",
           "Behaviour Healthy", "Healthy closing message last", actual,
           actual == "Healthy closing message last")


def test_rc_unknown_behaviour(record):
    messages = recs(profile(), behaviour="Unknown")
    actual = "No closing message" if not has(messages, "classified as") else "Closing message shown"
    record("WB-RC-34", RC, "generate_recommendations", "behaviour not in closing messages",
           "Behaviour Unknown", "No closing message", actual, actual == "No closing message")


def test_rc_shap_moves_top_feature_first(record):
    messages = recs(profile(), shap={"Essential_Spending_Ratio": -0.40, "Savings_Rate": 0.10})
    first = messages[0]
    ok = "Essential expenses" in first and first.endswith("strongest factor in your classification.")
    actual = "Essential message first with strongest-factor note" if ok else first[:40]
    record("WB-RC-35", RC, "generate_recommendations", "top SHAP feature has a matching message",
           "SHAP: Essential -0.40, Savings 0.10", "Essential message first with strongest-factor note",
           actual, ok)


def test_rc_shap_no_matching_message(record):
    p = profile(Rent=3000, Groceries=1500)
    messages = recs(p, shap={"Essential_Spending_Ratio": -0.40})
    ok = messages == recs(p) and not has(messages, "strongest factor")
    actual = "Order unchanged, no note" if ok else "Order changed"
    record("WB-RC-36", RC, "generate_recommendations", "top SHAP feature has no matching message",
           "SHAP: Essential top, essential Typical", "Order unchanged, no note", actual, ok)


# ==========================================================
# recommendation.py - SHAP helpers
# ==========================================================

def test_rc_top_shap_empty(record):
    actual = rc.get_top_shap_feature({})
    record("WB-RC-37", RC, "get_top_shap_feature", "no SHAP values", "{}", "None", str(actual),
           actual is None)


def test_rc_top_shap_largest_absolute(record):
    actual = rc.get_top_shap_feature({"Savings_Rate": 0.20, "Expense_Ratio": -0.35})
    record("WB-RC-38", RC, "get_top_shap_feature", "largest absolute value wins",
           "Savings 0.20, Expense -0.35", "Expense_Ratio", actual, actual == "Expense_Ratio")


def test_rc_describe_empty(record):
    actual = rc.describe_shap_explanation(None, "Healthy")
    record("WB-RC-39", RC, "describe_shap_explanation", "no SHAP values", "None",
           "Empty text", "Empty text" if actual == "" else actual, actual == "")


def test_rc_describe_display_name(record):
    text = rc.describe_shap_explanation({"Savings_Rate": 0.3}, "Healthy")
    actual = text.split(" had")[0]
    record("WB-RC-40", RC, "describe_shap_explanation", "SHAP values given",
           "Savings_Rate 0.3", "Savings Rate", actual, actual == "Savings Rate")


# ==========================================================
# Route helpers
# ==========================================================

def check(record, case_id, file, function, path, test_input, response, expected_code, expected_text):
    body = response.get_json() or {}
    message = body.get("error") or ("success" if body.get("success") else str(body))
    actual = f"{response.status_code} {message}"
    expected = f"{expected_code} {expected_text}"
    record(case_id, file, function, path, test_input, expected, actual,
           response.status_code == expected_code and expected_text in message)


@pytest.fixture(scope="module")
def unverified(client):
    client.post("/register", json={"name": "New", "email": "unverified@example.com",
                                   "password": "Test1234"})
    return database.get_user_by_email("unverified@example.com")["user_id"]


# ==========================================================
# expenses.py - create_expense()
# ==========================================================

EX = "expenses.py"


def test_ex_paths(client, record, user, unverified):
    base = {"user_id": user, "expense_date": "2026-01-10", "category": "Groceries", "amount": 50}
    cases = [
        ("WB-EX-01", "no body", "Empty body", {}, 400, "No transaction data"),
        ("WB-EX-02", "required field missing", "No amount",
         {k: v for k, v in base.items() if k != "amount"}, 400, "are required"),
        ("WB-EX-03", "email not verified", "Unverified user", {**base, "user_id": unverified},
         403, "verify your email"),
        ("WB-EX-04", "type not Expense/Income", "Type Transfer", {**base, "type": "Transfer"},
         400, "type must be"),
        ("WB-EX-05", "amount <= 0", "Amount 0", {**base, "amount": 0}, 400, "greater than 0"),
        ("WB-EX-06", "category not found", "Category Holiday", {**base, "category": "Holiday"},
         400, "Unknown category"),
        ("WB-EX-07", "goal id not a number", "funded_by_goal_id abc",
         {**base, "funded_by_goal_id": "abc"}, 400, "valid goal id"),
        ("WB-EX-08", "goal not found", "funded_by_goal_id 9999",
         {**base, "funded_by_goal_id": 9999}, 400, "Savings goal not found"),
        ("WB-EX-09", "valid expense", "Groceries RM50", base, 200, "success"),
        ("WB-EX-10", "valid income (no spending type)", "Salary RM3000",
         {**base, "type": "Income", "category": "Salary", "amount": 3000}, 200, "success"),
    ]
    for case_id, path, test_input, payload, code, text in cases:
        check(record, case_id, EX, "create_expense", path, test_input,
              client.post("/expenses", json=payload), code, text)


def test_ex_goal_funding(client, record, user):
    empty_goal = new_goal(client, user, name="Empty goal").get_json()["goal_id"]
    funded_goal = new_goal(client, user, name="Holiday").get_json()["goal_id"]
    client.post(f"/savings-goals/{funded_goal}/contribute", json={"user_id": user, "amount": 100})
    base = {"user_id": user, "expense_date": "2026-01-12", "category": "Groceries", "amount": 50}
    for case_id, gid, path, test_input, expected in [
        ("WB-EX-11", empty_goal, "goal has RM0 saved (not goal-funded)",
         "RM50 from goal with RM0", "Saved, not goal-funded"),
        ("WB-EX-12", funded_goal, "goal has enough saved (goal-funded)",
         "RM50 from goal with RM100", "Saved, RM50 from goal"),
    ]:
        expense_id = client.post("/expenses", json={**base, "funded_by_goal_id": gid}).get_json()["expense_id"]
        row = next(e for e in database.list_expenses(user, month="2026-01") if e["expense_id"] == expense_id)
        actual = (f"Saved, RM{row['funded_amount']:.0f} from goal" if row["funded_by_goal_id"]
                  else "Saved, not goal-funded")
        record(case_id, EX, "_resolve_funded_by_goal_id", path, test_input, expected, actual,
               actual == expected)


def test_ex_repeat_monthly(client, record, user):
    body = client.post("/expenses", json={"user_id": user, "expense_date": "2026-01-05",
                                          "category": "Utilities", "amount": 120,
                                          "repeat_monthly": True}).get_json()
    actual = "Recurring item created" if body.get("recurring_id") else "No recurring item"
    record("WB-EX-13", EX, "create_expense", "repeat_monthly ticked and not goal-funded",
           "Utilities RM120, repeat monthly", "Recurring item created", actual,
           actual == "Recurring item created")


# ==========================================================
# savings_goals.py - _parse_goal_fields() and contribute()
# ==========================================================

SG = "savings_goals.py"


def new_goal(client, user, **overrides):
    payload = {"user_id": user, "name": "Laptop", "target_amount": 3000,
               "target_date": "2027-06-30", "contribution_amount": 250,
               "contribution_frequency": "Monthly"}
    payload.update(overrides)
    return client.post("/savings-goals", json=payload)


def test_sg_goal_fields(client, record, user):
    cases = [
        ("WB-SG-01", "name blank", "Name ''", {"name": ""}, 400, "Goal name is required"),
        ("WB-SG-02", "target date blank", "Target date ''", {"target_date": ""}, 400,
         "target_date is required"),
        ("WB-SG-03", "target amount not a number", "Target 'abc'", {"target_amount": "abc"}, 400,
         "target_amount is required"),
        ("WB-SG-04", "contribution not a number", "Contribution 'abc'",
         {"contribution_amount": "abc"}, 400, "contribution_amount is required"),
        ("WB-SG-05", "frequency not allowed", "Frequency Yearly",
         {"contribution_frequency": "Yearly"}, 400, "Daily, Weekly or Monthly"),
        ("WB-SG-06", "target_amount <= 0", "Target 0", {"target_amount": 0}, 400, "greater than 0"),
        ("WB-SG-07", "contribution < 0", "Contribution -10", {"contribution_amount": -10},
         400, "cannot be negative"),
        ("WB-SG-08", "contribution = 0 (boundary, allowed)", "Contribution 0",
         {"contribution_amount": 0}, 200, "success"),
    ]
    for case_id, path, test_input, overrides, code, text in cases:
        check(record, case_id, SG, "_parse_goal_fields", path, test_input,
              new_goal(client, user, **overrides), code, text)


def test_sg_contribute(client, record, user, unverified):
    goal_id = new_goal(client, user).get_json()["goal_id"]
    paused_id = new_goal(client, user, name="Paused goal").get_json()["goal_id"]
    client.put(f"/savings-goals/{paused_id}/pause", json={"user_id": user})
    done_id = new_goal(client, user, name="Finished goal", target_amount=100).get_json()["goal_id"]
    client.post(f"/savings-goals/{done_id}/contribute", json={"user_id": user, "amount": 100})
    client.post(f"/savings-goals/{done_id}/finish",
                json={"user_id": user, "status": "Completed", "resolution": "keep"})
    cases = [
        ("WB-SG-09", "no body", "Empty body", goal_id, {}, 400, "No contribution data"),
        ("WB-SG-10", "user_id missing", "No user_id", goal_id, {"amount": 50}, 400,
         "user_id is required"),
        ("WB-SG-11", "email not verified", "Unverified user", goal_id,
         {"user_id": unverified, "amount": 50}, 403, "verify your email"),
        ("WB-SG-12", "amount missing", "No amount", goal_id, {"user_id": user}, 400,
         "amount is required"),
        ("WB-SG-13", "amount <= 0", "Amount -5", goal_id, {"user_id": user, "amount": -5}, 400,
         "greater than 0"),
        ("WB-SG-14", "goal not found", "Goal 9999", 9999, {"user_id": user, "amount": 50}, 404,
         "not found"),
        ("WB-SG-15", "goal paused", "Paused goal, RM50", paused_id, {"user_id": user, "amount": 50},
         400, "paused"),
        ("WB-SG-16", "valid contribution", "Active goal, RM50", goal_id,
         {"user_id": user, "amount": 50}, 200, "success"),
        ("WB-SG-17", "goal finished", "Completed goal, RM50", done_id,
         {"user_id": user, "amount": 50}, 400, "finished"),
    ]
    for case_id, path, test_input, gid, payload, code, text in cases:
        check(record, case_id, SG, "contribute", path, test_input,
              client.post(f"/savings-goals/{gid}/contribute", json=payload), code, text)


# ==========================================================
# budgets.py - set_budget() and view_budgets()
# ==========================================================

BU = "budgets.py"


def test_bu_set_budget(client, record, user, unverified):
    base = {"user_id": user, "month": "2026-02", "category": "Rent", "budget_amount": 500}
    cases = [
        ("WB-BU-01", "no body", "Empty body", {}, 400, "No budget data"),
        ("WB-BU-02", "required field missing", "No budget_amount",
         {k: v for k, v in base.items() if k != "budget_amount"}, 400, "are required"),
        ("WB-BU-03", "email not verified", "Unverified user", {**base, "user_id": unverified},
         403, "verify your email"),
    ]
    for case_id, path, test_input, payload, code, text in cases:
        check(record, case_id, BU, "set_budget", path, test_input,
              client.post("/budgets", json=payload), code, text)
    check(record, "WB-BU-04", BU, "view_budgets", "user_id missing", "No user_id",
          client.get("/budgets"), 400, "user_id is required")


def test_bu_negative_budget(client, record, user):
    check(record, "WB-BU-05", BU, "set_budget", "budget_amount < 0", "Budget -10",
          client.post("/budgets", json={"user_id": user, "month": "2026-02", "category": "Rent",
                                        "budget_amount": -10}), 400, "cannot be negative")


def test_bu_status_branches(client, record, user):
    month = "2025-11"  # before the recurring Utilities item from WB-EX-11 starts
    budgets = {"Rent": 100, "Groceries": 100, "Transport": 100, "Utilities": 100}
    spent = {"Rent": 120, "Groceries": 80, "Transport": 79, "Utilities": 100, "Entertainment": 50}
    for category, amount in budgets.items():
        client.post("/budgets", json={"user_id": user, "month": month, "category": category,
                                      "budget_amount": amount})
    for category, amount in spent.items():
        client.post("/expenses", json={"user_id": user, "expense_date": f"{month}-10",
                                       "category": category, "amount": amount})
    rows = {row["category"]: row["status"]
            for row in client.get(f"/budgets?user_id={user}&month={month}").get_json()["categories"]}
    cases = [
        ("WB-BU-06", "Entertainment", "budget = 0", "No budget, spent 50", "No Budget Set"),
        ("WB-BU-07", "Rent", "actual > budget", "Budget 100, spent 120", "Over Budget"),
        ("WB-BU-08", "Utilities", "actual = budget (boundary)", "Budget 100, spent 100",
         "Approaching Limit"),
        ("WB-BU-09", "Groceries", "actual = 80% of budget (boundary)", "Budget 100, spent 80",
         "Approaching Limit"),
        ("WB-BU-10", "Transport", "actual < 80% of budget", "Budget 100, spent 79", "Within Budget"),
    ]
    for case_id, category, path, test_input, expected in cases:
        actual = rows.get(category)
        record(case_id, BU, "view_budgets", path, test_input, expected, actual, actual == expected)


# ==========================================================
# database.py - _ensure_recurring_for_month()
# ==========================================================

AM = "database.py"


class FixedDate(date):
    @classmethod
    def today(cls):
        return cls(2026, 6, 15)


def test_am_paths(make_user, record, monkeypatch):
    monkeypatch.setattr(database, "date", FixedDate)
    uid = make_user("recurring@example.com")
    database.add_recurring_expense(uid, "Utilities", "Electric bill", 150, 10, "2026-03", "Expense")
    database.add_recurring_expense(uid, "Insurance", "Car insurance", 200, 20, "2026-03", "Expense")
    run = lambda month: database._ensure_recurring_for_month(uid, month, "Expense")
    cases = [
        ("WB-AM-01", "month after current month", "2026-07 (today 2026-06-15)", "2026-07", 0),
        ("WB-AM-02", "month before effective_from (both skipped)", "2026-02, items start 2026-03",
         "2026-02", 0),
        ("WB-AM-03", "past month, not logged yet (both added)", "2026-04", "2026-04", 2),
        ("WB-AM-04", "already logged (both skipped)", "2026-04 again", "2026-04", 0),
        ("WB-AM-05", "current month: day 10 reached, day 20 not reached",
         "2026-06, days 10 and 20 (today 15th)", "2026-06", 1),
    ]
    for case_id, path, test_input, month, expected in cases:
        actual = run(month)
        record(case_id, AM, "_ensure_recurring_for_month", path, test_input,
               f"{expected} added", f"{actual} added", actual == expected)

    database.add_recurring_expense(uid, "Salary", "", 4000, 1, "2026-03", "Income")
    database._ensure_recurring_for_month(uid, "2026-05", "Income")
    incomes = database.list_expenses(uid, month="2026-05", expense_type="Income")
    actual = incomes[0]["description"] if incomes else "Nothing added"
    record("WB-AM-06", AM, "_ensure_recurring_for_month", "Income item with no description",
           "Salary RM4000, 2026-05", "Recurring Income", actual, actual == "Recurring Income")


# ==========================================================
# auth.py - login()
# ==========================================================

LG = "auth.py"


def login(client, email, password):
    return client.post("/login", json={"email": email, "password": password})


def test_lg_paths(client, make_user, unverified, record):
    uid = make_user("login@example.com")
    database.create_user("Google User", "google@example.com", "", "google", True)
    cases = [
        ("WB-LG-01", "no body", "Empty body", lambda: client.post("/login", json={}), 400,
         "No login data"),
        ("WB-LG-02", "no account with email", "nobody@example.com",
         lambda: login(client, "nobody@example.com", "Test1234"), 401, "Invalid email or password."),
        ("WB-LG-03", "Google account", "google@example.com",
         lambda: login(client, "google@example.com", "x"), 400, "Google Sign-In"),
        ("WB-LG-04", "wrong password, attempts left = 2", "1st wrong password",
         lambda: login(client, "login@example.com", "wrong"), 401, "2 attempts remaining"),
        ("WB-LG-05", "wrong password, attempts left = 1 (singular)", "2nd wrong password",
         lambda: login(client, "login@example.com", "wrong"), 401, "1 attempt remaining"),
        ("WB-LG-06", "attempts reach limit (3)", "3rd wrong password",
         lambda: login(client, "login@example.com", "wrong"), 423, "Too many failed login attempts"),
        ("WB-LG-07", "account still locked", "Correct password while locked",
         lambda: login(client, "login@example.com", "Test1234"), 423, "temporarily locked"),
    ]
    for case_id, path, test_input, call, code, text in cases:
        check(record, case_id, LG, "login", path, test_input, call(), code, text)

    database.lock_account(uid, (datetime.now() - timedelta(minutes=1)).isoformat())
    check(record, "WB-LG-08", LG, "login", "lock has expired", "Correct password after lock ended",
          login(client, "login@example.com", "Test1234"), 200, "success")
    check(record, "WB-LG-09", LG, "login", "password correct, email not verified",
          "unverified@example.com", login(client, "unverified@example.com", "Test1234"),
          403, "verify your email")


# ==========================================================
# categories.py - add_category()
# ==========================================================

CA = "categories.py"


def test_ca_paths(client, record, user):
    base = {"user_id": user, "type": "Expense", "name": "Pet food", "spending_type": "Essential"}
    cases = [
        ("WB-CA-01", "no body", "Empty body", {}, 400, "No category data"),
        ("WB-CA-02", "user_id missing", "No user_id", {"type": "Expense", "name": "Pet food"},
         400, "user_id is required"),
        ("WB-CA-03", "type not Expense/Income", "Type Other", {**base, "type": "Other"}, 400,
         "type must be"),
        ("WB-CA-04", "name blank after cleaning", "Name '   '", {**base, "name": "   "}, 400,
         "name is required"),
        ("WB-CA-05", "Expense without spending type", "No spending_type",
         {k: v for k, v in base.items() if k != "spending_type"}, 400, "spending_type must be"),
        ("WB-CA-06", "valid Expense category", "Pet food, Essential", base, 200, "success"),
        ("WB-CA-07", "same name ignoring case and spaces", "'pet  FOOD'",
         {**base, "name": "pet  FOOD"}, 409, "already exists"),
        ("WB-CA-08", "valid Income category (no spending type)", "Income 'Tutoring'",
         {"user_id": user, "type": "Income", "name": "Tutoring"}, 200, "success"),
    ]
    for case_id, path, test_input, payload, code, text in cases:
        check(record, case_id, CA, "add_category", path, test_input,
              client.post("/categories", json=payload), code, text)


# ==========================================================
# settings.py - _parse_recurring_item() and change_password()
# ==========================================================

ST = "settings.py"


def test_st_recurring(client, record, user, unverified):
    base = {"user_id": user, "category": "Rent", "amount": 1200, "day_of_month": 5}
    cases = [
        ("WB-ST-01", "required field missing", "No day_of_month",
         {k: v for k, v in base.items() if k != "day_of_month"}, 400, "are required"),
        ("WB-ST-02", "type not Expense/Income", "Type Bonus", {**base, "type": "Bonus"}, 400,
         "type must be"),
        ("WB-ST-03", "email not verified", "Unverified user", {**base, "user_id": unverified},
         403, "verify your email"),
        ("WB-ST-04", "amount <= 0", "Amount 0", {**base, "amount": 0}, 400, "greater than 0"),
        ("WB-ST-05", "day < 1", "Day 0", {**base, "day_of_month": 0}, 400, "between 1 and 28"),
        ("WB-ST-06", "day > 28", "Day 29", {**base, "day_of_month": 29}, 400, "between 1 and 28"),
        ("WB-ST-07", "category not found", "Category Holiday", {**base, "category": "Holiday"},
         400, "Unknown expense category"),
        ("WB-ST-08", "day = 28 (boundary)", "Rent RM1200, day 28", {**base, "day_of_month": 28},
         200, "success"),
        ("WB-ST-09", "valid Income item, day = 1 (boundary)", "Salary RM3000, day 1",
         {**base, "type": "Income", "category": "Salary", "amount": 3000, "day_of_month": 1},
         200, "success"),
    ]
    for case_id, path, test_input, payload, code, text in cases:
        check(record, case_id, ST, "_parse_recurring_item", path, test_input,
              client.post("/recurring-expenses", json=payload), code, text)


def test_st_change_password(client, make_user, record):
    uid = make_user("password@example.com")
    gid = database.create_user("Google Two", "google2@example.com", "", "google", True)
    put = lambda payload: client.put("/change-password", json=payload)
    cases = [
        ("WB-ST-10", "no body", "Empty body", {}, 400, "No password data"),
        ("WB-ST-11", "user_id missing", "No user_id",
         {"current_password": "Test1234", "new_password": "NewPass1"}, 400, "user_id is required"),
        ("WB-ST-12", "a password missing", "No current password",
         {"user_id": uid, "new_password": "NewPass1"}, 400, "both required"),
        ("WB-ST-13", "new password < 6 characters", "New '12345'",
         {"user_id": uid, "current_password": "Test1234", "new_password": "12345"}, 400,
         "at least 6"),
        ("WB-ST-14", "account not found", "User 99999",
         {"user_id": 99999, "current_password": "Test1234", "new_password": "NewPass1"}, 404,
         "Account not found"),
        ("WB-ST-15", "Google account", "Google user",
         {"user_id": gid, "current_password": "x", "new_password": "NewPass1"}, 400,
         "Google Sign-In"),
        ("WB-ST-16", "current password wrong", "Current 'Wrong1'",
         {"user_id": uid, "current_password": "Wrong1", "new_password": "NewPass1"}, 401,
         "incorrect"),
        ("WB-ST-17", "valid change, new = 6 characters (boundary)", "New '123456'",
         {"user_id": uid, "current_password": "Test1234", "new_password": "123456"}, 200, "success"),
    ]
    for case_id, path, test_input, payload, code, text in cases:
        check(record, case_id, ST, "change_password", path, test_input, put(payload), code, text)
