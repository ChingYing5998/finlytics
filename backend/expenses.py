# ==========================================================
# expenses.py
# Transaction (Expense / Income) CRUD
# ==========================================================

from datetime import date
from flask import Blueprint, request, jsonify
from auth_guard import verified_email_required
from database import (
    add_expense,
    list_expenses,
    update_expense,
    delete_expense,
    find_category,
    get_savings_goal_by_id,
    get_expense_by_id,
    ensure_recurring_expenses_for_month,
    ensure_recurring_income_for_month,
    start_recurring_from_expense
)

expenses_bp = Blueprint("expenses", __name__)

VALID_TYPES = ("Expense", "Income")


def _is_iso_date(value):
    try:
        date.fromisoformat(value)
        return True
    except (TypeError, ValueError):
        return False


def _resolve_funded_by_goal_id(data, user_id, amount, already_withdrawn=0):
    """Validates 'funded_by_goal_id' when present: the goal must belong to this user."""

    funded_by_goal_id = data.get("funded_by_goal_id")

    if not funded_by_goal_id:
        return None, 0, None

    try:
        funded_by_goal_id = int(funded_by_goal_id)
    except (TypeError, ValueError):
        return None, 0, "funded_by_goal_id must be a valid goal id."

    goal = get_savings_goal_by_id(funded_by_goal_id, user_id)

    if not goal:
        return None, 0, "Savings goal not found."

    available = goal["saved_amount"] + already_withdrawn
    funded_amount = min(amount, max(available, 0))

    if funded_amount <= 0:
        return None, 0, None

    return funded_by_goal_id, funded_amount, None


# ==========================================================
# Add Expense / Income
# ==========================================================

@expenses_bp.route("/expenses", methods=["POST"])
def create_expense():
    data = request.get_json()

    if not data:
        return jsonify({"error": "No transaction data was provided."}), 400

    try:
        user_id = int(data["user_id"])
        expense_date = data["expense_date"]
        category = data["category"]
        amount = float(data["amount"])

    except (KeyError, TypeError, ValueError):
        return jsonify({
            "error": "user_id, expense_date, category and amount are required."
        }), 400

    guard = verified_email_required(user_id)
    if guard:
        return guard

    expense_type = data.get("type") or "Expense"

    if expense_type not in VALID_TYPES:
        return jsonify({"error": "type must be 'Expense' or 'Income'."}), 400

    if amount <= 0:
        return jsonify({"error": "Amount must be greater than 0."}), 400

    category_row = find_category(user_id, expense_type, category)

    if not category_row:
        return jsonify({"error": "Unknown category."}), 400

    # spending_type is never taken from the client.
    spending_type = category_row.get("spending_type") or "Essential" if expense_type == "Expense" else None
    description = data.get("description") or ""
    funded_by_goal_id = None
    funded_amount = None

    if expense_type == "Expense":
        funded_by_goal_id, funded_amount, error = _resolve_funded_by_goal_id(data, user_id, amount)

        if error:
            return jsonify({"error": error}), 400

    expense_id = add_expense(
        user_id, expense_date, category, description, amount, expense_type,
        funded_by_goal_id, funded_amount, spending_type
    )

    response = {
        "success": True,
        "expense_id": expense_id
    }

    # "Repeat every month" ticked: this expense or income also becomes an automatic monthly item that also can managed in Settings). 
    # Not for expenses paid from a savings goal.
    if data.get("repeat_monthly") and not funded_by_goal_id and _is_iso_date(expense_date):
        recurring_id, day_of_month, effective_from_month = start_recurring_from_expense(
            user_id, expense_id, category, description.strip()[:60], amount, expense_date,
            expense_type
        )
        response.update({
            "recurring_id": recurring_id,
            "day_of_month": day_of_month,
            "effective_from_month": effective_from_month
        })

    return jsonify(response)


# ==========================================================
# List Expenses / Income
# ==========================================================

@expenses_bp.route("/expenses", methods=["GET"])
def get_expenses():
    user_id = request.args.get("user_id", type=int)

    if not user_id:
        return jsonify({"error": "user_id is required."}), 400

    month = request.args.get("month")
    category = request.args.get("category")
    expense_type = request.args.get("type") or "Expense"
    spending_type = request.args.get("spending_type") or None

    if expense_type not in VALID_TYPES:
        return jsonify({"error": "type must be 'Expense' or 'Income'."}), 400

    # Automatic monthly bills and incomes due by now are added before listing, so the list is complete whichever page asks first
    if month and expense_type == "Expense":
        ensure_recurring_expenses_for_month(user_id, month)
    elif month and expense_type == "Income":
        ensure_recurring_income_for_month(user_id, month)

    expenses = list_expenses(
        user_id, month=month, category=category, expense_type=expense_type,
        spending_type=spending_type
    )

    total = sum(expense["amount"] for expense in expenses)

    return jsonify({
        "success": True,
        "expenses": expenses,
        "total": total
    })


# ==========================================================
# Update Expense / Income
# ==========================================================

@expenses_bp.route("/expenses/<int:expense_id>", methods=["PUT"])
def edit_expense(expense_id):
    data = request.get_json()

    if not data:
        return jsonify({"error": "No transaction data was provided."}), 400

    try:
        user_id = int(data["user_id"])
        expense_date = data["expense_date"]
        category = data["category"]
        amount = float(data["amount"])

    except (KeyError, TypeError, ValueError):
        return jsonify({
            "error": "user_id, expense_date, category and amount are required."
        }), 400

    guard = verified_email_required(user_id)
    if guard:
        return guard

    expense_type = data.get("type") or "Expense"

    if expense_type not in VALID_TYPES:
        return jsonify({"error": "type must be 'Expense' or 'Income'."}), 400

    if amount <= 0:
        return jsonify({"error": "Amount must be greater than 0."}), 400

    category_row = find_category(user_id, expense_type, category)

    if not category_row:
        return jsonify({"error": "Unknown category."}), 400

    spending_type = category_row.get("spending_type") or "Essential" if expense_type == "Expense" else None
    description = data.get("description") or ""
    funded_by_goal_id = None
    funded_amount = None

    if expense_type == "Expense":
        existing = get_expense_by_id(expense_id, user_id)
        already_withdrawn = 0

        if existing and existing.get("funded_by_goal_id") == data.get("funded_by_goal_id"):
            already_withdrawn = existing.get("funded_amount")
            if already_withdrawn is None:
                already_withdrawn = existing["amount"]

        funded_by_goal_id, funded_amount, error = _resolve_funded_by_goal_id(
            data, user_id, amount, already_withdrawn
        )

        if error:
            return jsonify({"error": error}), 400

    updated = update_expense(
        expense_id, user_id, expense_date, category, description, amount, expense_type,
        funded_by_goal_id, funded_amount, spending_type
    )

    if not updated:
        return jsonify({"error": "Expense not found."}), 404

    return jsonify({"success": True})


# ==========================================================
# Delete Expense / Income
# ==========================================================

@expenses_bp.route("/expenses/<int:expense_id>", methods=["DELETE"])
def remove_expense(expense_id):
    user_id = request.args.get("user_id", type=int)

    if not user_id:
        return jsonify({"error": "user_id is required."}), 400

    guard = verified_email_required(user_id)
    if guard:
        return guard

    deleted = delete_expense(expense_id, user_id)

    if not deleted:
        return jsonify({"error": "Expense not found."}), 404

    return jsonify({"success": True})