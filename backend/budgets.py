# ==========================================================
# budgets.py
# Budget Management
# ==========================================================

from datetime import date

from flask import Blueprint, request, jsonify

from auth_guard import verified_email_required
from database import (
    upsert_budget,
    get_budgets,
    delete_budgets_for_month,
    get_recommended_budgets,
    get_budget_history,
    list_expenses,
    split_expense_by_funding_source,
    ensure_recurring_income_for_month,
    get_income_total,
    get_savings_goal,
    previous_month_str
)


budgets_bp = Blueprint("budgets", __name__)


# ==========================================================
# Recommended Budgets (from the dataset)
# ==========================================================
# Recommended budget = the user's monthly income x the median share of
# income that users in the training dataset spend on that category,
# with the 25th-75th percentile shown as the usual range. These are the
# same reference values as the personalised recommendations
# (recommendation.py), so budgets and recommendations agree.
# Education and Loan_Repayment are only recommended to users who have
# paid them in the last 3 months (the dataset ranges only count payers).
# User-created categories have no dataset range, so they get none.

# Budget category -> reference key in recommendation_reference.pkl
REFERENCE_KEYS = {
    "Rent": "Rent_Ratio",
    "Groceries": "Groceries_Ratio",
    "Transport": "Transport_Ratio",
    "Utilities": "Utilities_Ratio",
    "Entertainment": "Entertainment_Ratio",
    "Eating_Out": "EatingOut_Ratio"
}

# Budget category -> key in recommendation.commitment_references()
COMMITMENT_KEYS = {
    "Healthcare": "Healthcare",
    "Education": "Education",
    "Insurance": "Insurance",
    "Loan_Repayment": "Loan_Repayment",
    "Others": "Miscellaneous"
}

PAYERS_ONLY = {"Education", "Loan_Repayment"}


def _round_to(amount, step=5):
    return round(amount / step) * step


def dataset_recommended_budgets(user_id, month):

    from recommendation import recommendation_reference, commitment_references

    # This month's income, or last month's while this month has none
    income_month = month
    income = get_income_total(user_id, month)

    if income <= 0:
        income_month = previous_month_str(month)
        income = get_income_total(user_id, income_month)

    if income <= 0:
        return {"amounts": {}, "ranges": {}, "income": 0, "income_month": None}

    # Categories paid in the last 3 months (for the payers-only ones)
    paid_recently = {
        category for category, total in get_recommended_budgets(user_id, month).items()
        if total > 0
    }

    references = {
        category: recommendation_reference.get(key)
        for category, key in REFERENCE_KEYS.items()
    }

    commitments = commitment_references()

    for category, key in COMMITMENT_KEYS.items():
        references[category] = commitments.get(key)

    amounts = {}
    ranges = {}

    for category, reference in references.items():

        if not reference:
            continue

        if category in PAYERS_ONLY and category not in paid_recently:
            continue

        median = reference.get("median", (reference["q25"] + reference["q75"]) / 2)

        amounts[category] = _round_to(income * float(median))
        ranges[category] = {
            "low": _round_to(income * float(reference["q25"])),
            "high": _round_to(income * float(reference["q75"]))
        }

    return {
        "amounts": amounts,
        "ranges": ranges,
        "income": income,
        "income_month": income_month
    }


# ==========================================================
# Set Monthly Budget For A Category
# ==========================================================

@budgets_bp.route("/budgets", methods=["POST"])
def set_budget():

    data = request.get_json()

    if not data:
        return jsonify({"error": "No budget data was provided."}), 400

    try:
        user_id = int(data["user_id"])
        month = data["month"]
        category = data["category"]
        budget_amount = float(data["budget_amount"])

    except (KeyError, TypeError, ValueError):
        return jsonify({
            "error": "user_id, month, category and budget_amount are required."
        }), 400

    guard = verified_email_required(user_id)
    if guard:
        return guard

    if budget_amount < 0:
        return jsonify({"error": "Budget amount cannot be negative."}), 400

    upsert_budget(user_id, month, category, budget_amount)

    return jsonify({"success": True})


# ==========================================================
# Budget vs Actual
# ==========================================================
# Actual spending is never stored separately - it's always
# calculated fresh from the expenses table for the month.
#
# A Monthly Budget tracks how far this month's INCOME stretches, so
# an expense (fully or partly) paid from money already saved in a
# goal isn't counted here - it's real spending (still shown in full
# in Expense History / Spending Overview), just not spending that
# competes with this month's budgeted income. Only the income-funded
# portion of each expense counts towards actual_amount.

@budgets_bp.route("/budgets", methods=["GET"])
def view_budgets():

    user_id = request.args.get("user_id", type=int)

    if not user_id:
        return jsonify({"error": "user_id is required."}), 400

    month = request.args.get("month") or date.today().strftime("%Y-%m")

    budget_amounts = get_budgets(user_id, month)

    expenses = list_expenses(user_id, month=month)

    actual_totals = {}

    for expense in expenses:

        income_funded_amount, _ = split_expense_by_funding_source(expense)

        actual_totals[expense["category"]] = (
            actual_totals.get(expense["category"], 0) + income_funded_amount
        )

    categories = sorted(set(budget_amounts) | set(actual_totals))

    rows = []
    total_budget = 0
    total_actual = 0

    for category in categories:

        budget_amount = budget_amounts.get(category, 0)
        actual_amount = actual_totals.get(category, 0)

        total_budget += budget_amount
        total_actual += actual_amount

        if budget_amount == 0:
            status = "No Budget Set"

        elif actual_amount > budget_amount:
            status = "Over Budget"

        elif actual_amount >= budget_amount * 0.8:
            status = "Approaching Limit"

        else:
            status = "Within Budget"

        rows.append({
            "category": category,
            "budget_amount": budget_amount,
            "actual_amount": actual_amount,
            "difference": budget_amount - actual_amount,
            "status": status
        })

    utilisation = (total_actual / total_budget) if total_budget else 0

    # Monthly plan: income minus the savings target is what's
    # available to spend, so the page can warn when the category
    # budgets add up to more than that.
    ensure_recurring_income_for_month(user_id, month)

    income = get_income_total(user_id, month)
    savings_target = get_savings_goal(user_id)
    available_to_spend = income - savings_target

    return jsonify({
        "success": True,
        "month": month,
        "categories": rows,
        "total_budget": total_budget,
        "total_actual": total_actual,
        "utilisation": utilisation,
        "income": income,
        "savings_target": savings_target,
        "available_to_spend": available_to_spend,
        "unbudgeted_amount": available_to_spend - total_budget,
        **_recommendation_fields(user_id, month)
    })


def _recommendation_fields(user_id, month):

    recommended = dataset_recommended_budgets(user_id, month)

    return {
        "recommended_amounts": recommended["amounts"],
        "recommended_ranges": recommended["ranges"],
        "recommendation_income": recommended["income"],
        "recommendation_income_month": recommended["income_month"]
    }


# ==========================================================
# Reset Budgets
# ==========================================================

@budgets_bp.route("/budgets", methods=["DELETE"])
def reset_budgets():

    user_id = request.args.get("user_id", type=int)

    if not user_id:
        return jsonify({"error": "user_id is required."}), 400

    month = request.args.get("month") or date.today().strftime("%Y-%m")

    guard = verified_email_required(user_id)
    if guard:
        return guard

    delete_budgets_for_month(user_id, month)

    return jsonify({"success": True})


# ==========================================================
# Budget History
# ==========================================================

@budgets_bp.route("/budgets/history", methods=["GET"])
def budget_history():

    user_id = request.args.get("user_id", type=int)

    if not user_id:
        return jsonify({"error": "user_id is required."}), 400

    months = request.args.get("months", default=6, type=int)

    return jsonify({
        "success": True,
        "history": get_budget_history(user_id, months)
    })
