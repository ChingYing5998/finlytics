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
    get_recurring_income_settings,
    update_recurring_income_settings,
    has_income_logged_for_month,
    next_month_str,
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
# Recurring Monthly Income
# ==========================================================
# A default income the system auto-logs as an ordinary, editable Income transaction once a month
# (see database.ensure_recurring_income_for_month()).

@settings_bp.route("/recurring-income", methods=["GET"])
def view_recurring_income():
    user_id = request.args.get("user_id", type=int)

    if not user_id:
        return jsonify({"error": "user_id is required."}), 400

    settings = get_recurring_income_settings(user_id) or {
        "enabled": False,
        "amount": 0,
        "day_of_month": 1,
        "category": None,
        "effective_from_month": None
    }

    return jsonify({
        "success": True,
        "settings": settings
    })


@settings_bp.route("/recurring-income", methods=["PUT"])
def update_recurring_income():
    data = request.get_json()

    if not data:
        return jsonify({"error": "No recurring income data was provided."}), 400

    try:
        user_id = int(data["user_id"])
        amount = float(data["amount"])
        day_of_month = int(data["day_of_month"])

    except (KeyError, TypeError, ValueError):
        return jsonify({
            "error": "user_id, amount and day_of_month are required."
        }), 400

    guard = verified_email_required(user_id)
    if guard:
        return guard

    enabled = bool(data.get("enabled"))
    category = data.get("category")

    if amount < 0:
        return jsonify({"error": "Amount cannot be negative."}), 400

    if day_of_month < 1 or day_of_month > 28:
        return jsonify({"error": "Day of month must be between 1 and 28."}), 400

    if enabled:
        if not category:
            return jsonify({"error": "An income category is required."}), 400

        if not find_category(user_id, "Income", category):
            return jsonify({"error": "Unknown income category."}), 400

    current_month = date.today().strftime("%Y-%m")

    # This month already has its own Income row in this category (manual or from a previous
    # recurring setup).
    already_settled_this_month = bool(
        category and has_income_logged_for_month(user_id, category, current_month)
    )

    effective_from_month = (
        next_month_str(current_month) if already_settled_this_month else current_month
    )

    update_recurring_income_settings(
        user_id, enabled, amount, day_of_month, category, effective_from_month
    )

    return jsonify({"success": True})


# ==========================================================
# Recurring Monthly Expenses
# ==========================================================
# Fixed bills the system auto-logs as ordinary, editable Expense transactions once a month
# (see database.ensure_recurring_expenses_for_month()).

@settings_bp.route("/recurring-expenses", methods=["GET"])
def view_recurring_expenses():
    user_id = request.args.get("user_id", type=int)

    if not user_id:
        return jsonify({"error": "user_id is required."}), 400

    return jsonify({
        "success": True,
        "recurring_expenses": get_recurring_expenses(user_id)
    })


@settings_bp.route("/recurring-expenses", methods=["POST"])
def create_recurring_expense():
    data = request.get_json()

    if not data:
        return jsonify({"error": "No recurring expense data was provided."}), 400

    try:
        user_id = int(data["user_id"])
        amount = float(data["amount"])
        day_of_month = int(data["day_of_month"])
        category = data["category"]

    except (KeyError, TypeError, ValueError):
        return jsonify({
            "error": "user_id, category, amount and day_of_month are required."
        }), 400

    guard = verified_email_required(user_id)
    if guard:
        return guard

    if amount <= 0:
        return jsonify({"error": "Amount must be greater than 0."}), 400

    if day_of_month < 1 or day_of_month > 28:
        return jsonify({"error": "Day of month must be between 1 and 28."}), 400

    if not find_category(user_id, "Expense", category):
        return jsonify({"error": "Unknown expense category."}), 400

    description = (data.get("description") or "").strip()[:60]

    # Starts this month if the bill's day has not passed yet; otherwise next month, since this
    # month's bill has probably been paid and logged already.
    effective_from_month = bill_start_month(day_of_month)

    recurring_id = add_recurring_expense(
        user_id, category, description, amount, day_of_month, effective_from_month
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
        return jsonify({"error": "No recurring expense data was provided."}), 400

    try:
        user_id = int(data["user_id"])
        amount = float(data["amount"])
        day_of_month = int(data["day_of_month"])
        category = data["category"]

    except (KeyError, TypeError, ValueError):
        return jsonify({
            "error": "user_id, category, amount and day_of_month are required."
        }), 400

    guard = verified_email_required(user_id)
    if guard:
        return guard

    if amount <= 0:
        return jsonify({"error": "Amount must be greater than 0."}), 400

    if day_of_month < 1 or day_of_month > 28:
        return jsonify({"error": "Day of month must be between 1 and 28."}), 400

    if not find_category(user_id, "Expense", category):
        return jsonify({"error": "Unknown expense category."}), 400

    description = (data.get("description") or "").strip()[:60]

    if not update_recurring_expense(recurring_id, user_id, category, description, amount, day_of_month):
        return jsonify({"error": "Recurring expense not found."}), 404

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
        return jsonify({"error": "Recurring expense not found."}), 404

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