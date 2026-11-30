# ==========================================================
# settings.py
# Account Preferences + Reminders
# ==========================================================

from datetime import date

from flask import Blueprint, request, jsonify
from werkzeug.security import generate_password_hash, check_password_hash

from auth_guard import verified_email_required
from database import (
    get_preferences,
    save_preferences,
    get_savings_goal,
    get_goal_contributions_saved_total,
    update_savings_target,
    get_user_by_id,
    update_user_password,
    find_category,
    get_recurring_expenses,
    add_recurring_expense,
    delete_recurring_expense,
    update_recurring_expense,
    bill_start_month
)


settings_bp = Blueprint("settings", __name__)


VALID_REMINDER_FREQUENCIES = ("daily", "every_3_days", "weekly", "off")


@settings_bp.route("/preferences", methods=["GET"])
def view_preferences():
    user_id = request.args.get("user_id", type=int)

    if not user_id:
        return jsonify({"error": "user_id is required."}), 400

    preferences = get_preferences(user_id) or {
        "reminder_enabled": False,
        "reminder_frequency": "off",
        "reminder_day": None,
        "reminder_time": None
    }

    return jsonify({
        "success": True,
        "preferences": preferences,
        "savings_goal": get_savings_goal(user_id),
        "saved_this_month": get_goal_contributions_saved_total(
            user_id,
            date.today().strftime("%Y-%m")
        )
    })


@settings_bp.route("/preferences", methods=["PUT"])
def update_preferences():
    data = request.get_json()

    if not data:
        return jsonify({"error": "No preference data was provided."}), 400

    try:
        user_id = int(data["user_id"])

    except (KeyError, TypeError, ValueError):
        return jsonify({"error": "user_id is required."}), 400

    reminder_frequency = data.get("reminder_frequency") or "off"

    if reminder_frequency not in VALID_REMINDER_FREQUENCIES:
        reminder_frequency = "off"

    reminder_enabled = reminder_frequency != "off"
    reminder_day = (
        data.get("reminder_day")
        if reminder_enabled and reminder_frequency == "weekly"
        else None
    )

    reminder_time = data.get("reminder_time") if reminder_enabled else None
    save_preferences(
        user_id,
        reminder_enabled,
        reminder_frequency,
        reminder_day,
        reminder_time
    )

    return jsonify({"success": True})


@settings_bp.route("/savings-goal", methods=["PUT"])
def update_savings_goal():
    data = request.get_json()

    if not data:
        return jsonify({"error": "No savings goal data was provided."}), 400

    try:
        user_id = int(data["user_id"])
        monthly_savings_target = round(float(data["monthly_savings_target"]), 2)

    except (KeyError, TypeError, ValueError):
        return jsonify({
            "error": "user_id and monthly_savings_target are required."
        }), 400

    guard = verified_email_required(user_id)
    if guard:
        return guard

    if monthly_savings_target < 0:
        return jsonify({"error": "Savings goal cannot be negative."}), 400

    update_savings_target(user_id, monthly_savings_target)

    return jsonify({"success": True})


# ==========================================================
# Recurring Monthly Expenses and Income
# ==========================================================
# Fixed bills (type 'Expense') and regular incomes such as a salary (type 'Income') that the
# system auto-logs as ordinary, editable transactions once a month
# (see database.ensure_recurring_expenses_for_month() / ensure_recurring_income_for_month()).

RECURRING_TYPES = ("Expense", "Income")


def _recurring_type(value):
    return value if value in RECURRING_TYPES else None


def _parse_recurring_item(data):
    """Validates the fields shared by adding and editing. Returns (fields, error_response)."""

    try:
        user_id = int(data["user_id"])
        amount = float(data["amount"])
        day_of_month = int(data["day_of_month"])
        category = data["category"]

    except (KeyError, TypeError, ValueError):
        return None, (jsonify({
            "error": "user_id, category, amount and day_of_month are required."
        }), 400)

    item_type = _recurring_type(data.get("type") or "Expense")

    if not item_type:
        return None, (jsonify({"error": "type must be 'Expense' or 'Income'."}), 400)

    guard = verified_email_required(user_id)
    if guard:
        return None, guard

    if amount <= 0:
        return None, (jsonify({"error": "Amount must be greater than 0."}), 400)

    if day_of_month < 1 or day_of_month > 28:
        return None, (jsonify({"error": "Day of month must be between 1 and 28."}), 400)

    if not find_category(user_id, item_type, category):
        return None, (jsonify({"error": f"Unknown {item_type.lower()} category."}), 400)

    return {
        "user_id": user_id,
        "amount": amount,
        "day_of_month": day_of_month,
        "category": category,
        "item_type": item_type,
        "description": (data.get("description") or "").strip()[:60]
    }, None


@settings_bp.route("/recurring-expenses", methods=["GET"])
def view_recurring_expenses():
    user_id = request.args.get("user_id", type=int)
    item_type = _recurring_type(request.args.get("type") or "Expense")

    if not user_id or not item_type:
        return jsonify({"error": "user_id and a valid type are required."}), 400

    return jsonify({
        "success": True,
        "recurring_expenses": get_recurring_expenses(user_id, item_type)
    })


@settings_bp.route("/recurring-expenses", methods=["POST"])
def create_recurring_expense():
    data = request.get_json()

    if not data:
        return jsonify({"error": "No recurring item data was provided."}), 400

    fields, error = _parse_recurring_item(data)

    if error:
        return error

    # Starts this month if its day has not passed yet; otherwise next month, since this month's
    # bill or income has probably been paid and logged already.
    effective_from_month = bill_start_month(fields["day_of_month"])

    recurring_id = add_recurring_expense(
        fields["user_id"], fields["category"], fields["description"], fields["amount"],
        fields["day_of_month"], effective_from_month, fields["item_type"]
    )

    return jsonify({
        "success": True,
        "recurring_id": recurring_id,
        "effective_from_month": effective_from_month
    })


@settings_bp.route("/recurring-expenses/<int:recurring_id>", methods=["PUT"])
def edit_recurring_expense(recurring_id):
    data = request.get_json()

    if not data:
        return jsonify({"error": "No recurring item data was provided."}), 400

    fields, error = _parse_recurring_item(data)

    if error:
        return error

    if not update_recurring_expense(
        recurring_id, fields["user_id"], fields["category"], fields["description"],
        fields["amount"], fields["day_of_month"], fields["item_type"]
    ):
        return jsonify({"error": "Recurring item not found."}), 404

    return jsonify({"success": True})


@settings_bp.route("/recurring-expenses/<int:recurring_id>", methods=["DELETE"])
def remove_recurring_expense(recurring_id):
    user_id = request.args.get("user_id", type=int)

    if not user_id:
        return jsonify({"error": "user_id is required."}), 400

    guard = verified_email_required(user_id)
    if guard:
        return guard

    if not delete_recurring_expense(recurring_id, user_id):
        return jsonify({"error": "Recurring item not found."}), 404

    return jsonify({"success": True})


# ==========================================================
# Change Password (already logged in)
# ==========================================================
# A separate, unrelated flow from Forgot Password.

@settings_bp.route("/change-password", methods=["PUT"])
def change_password():
    data = request.get_json()

    if not data:
        return jsonify({"error": "No password data was provided."}), 400

    try:
        user_id = int(data["user_id"])

    except (KeyError, TypeError, ValueError):
        return jsonify({"error": "user_id is required."}), 400

    current_password = data.get("current_password") or ""
    new_password = data.get("new_password") or ""

    if not current_password or not new_password:
        return jsonify({
            "error": "Current password and new password are both required."
        }), 400

    if len(new_password) < 6:
        return jsonify({
            "error": "New password must be at least 6 characters."
        }), 400

    user = get_user_by_id(user_id)

    if not user:
        return jsonify({"error": "Account not found."}), 404

    if user["auth_provider"] == "google":
        return jsonify({
            "error": (
                "This account uses Google Sign-In and does not have "
                "a password to change."
            )
        }), 400

    if not check_password_hash(user["password"], current_password):
        return jsonify({"error": "Current password is incorrect."}), 401

    update_user_password(user_id, generate_password_hash(new_password))

    return jsonify({"success": True})