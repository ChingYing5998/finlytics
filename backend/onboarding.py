# ==========================================================
# onboarding.py
# New-user Onboarding (feeling, goals, habits, reminder)
# ==========================================================

from datetime import date

from flask import Blueprint, request, jsonify

from auth_guard import verified_email_required
from database import (
    save_preferences,
    save_goals,
    get_goals,
    mark_onboarding_completed,
    create_savings_goal,
    get_savings_goals
)


onboarding_bp = Blueprint("onboarding", __name__)


# Same icons as the goal choices on the onboarding page
GOAL_ICONS = {
    "Emergency Fund": "🛟",
    "Housing": "🏠",
    "Education": "🎓",
    "Travel": "✈️",
    "Family": "👨‍👩‍👧",
    "General Savings": "💰"
}

# A goal created at sign-up starts with one year of saving as its
# target; the user can change the amount and date later
STARTING_GOAL_MONTHS = 12


def create_starting_savings_goals(user_id, goal_types, monthly_savings_target):

    # Turns the goal types picked at sign-up into savings goals the user
    # can add money to. The monthly savings target is split equally
    # between them; with no goal type picked, one General Savings goal
    # holds the whole target. Goals that already exist are skipped.

    if not monthly_savings_target or monthly_savings_target <= 0:
        return

    names = list(dict.fromkeys(goal_types)) or ["General Savings"]

    existing = {
        goal["name"].strip().lower()
        for goal in get_savings_goals(user_id)
    }

    monthly_amount = round(monthly_savings_target / len(names), 2)

    today = date.today()
    months_ahead = today.month - 1 + STARTING_GOAL_MONTHS
    target_date = f"{today.year + months_ahead // 12}-{months_ahead % 12 + 1:02d}"

    for name in names:

        if name.strip().lower() in existing:
            continue

        create_savings_goal(
            user_id,
            name,
            GOAL_ICONS.get(name, "🎯"),
            monthly_amount * STARTING_GOAL_MONTHS,
            target_date,
            monthly_amount,
            "Monthly",
            monthly_amount,
            None
        )


@onboarding_bp.route("/goals", methods=["GET"])
def list_goals():

    user_id = request.args.get("user_id", type=int)

    if not user_id:
        return jsonify({"error": "user_id is required."}), 400

    return jsonify({
        "success": True,
        "goals": get_goals(user_id)
    })


@onboarding_bp.route("/onboarding", methods=["POST"])
def complete_onboarding():

    data = request.get_json()

    if not data:
        return jsonify({"error": "No onboarding data was provided."}), 400

    try:
        user_id = int(data["user_id"])

    except (KeyError, TypeError, ValueError):
        return jsonify({"error": "user_id is required."}), 400

    guard = verified_email_required(user_id)
    if guard:
        return guard

    financial_feeling = data.get("financial_feeling") or ""
    goal_types = data.get("goal_types") or []
    habit_difficulty = data.get("habit_difficulty") or ""

    reminder_frequency = data.get("reminder_frequency") or "off"

    if reminder_frequency not in ("daily", "every_3_days", "weekly", "off"):
        reminder_frequency = "off"

    reminder_enabled = reminder_frequency != "off"

    reminder_day = (
        data.get("reminder_day")
        if reminder_enabled and reminder_frequency == "weekly"
        else None
    )

    reminder_time = data.get("reminder_time") if reminder_enabled else None

    monthly_savings_target = data.get("monthly_savings_target")

    try:

        monthly_savings_target = (
            float(monthly_savings_target)
            if monthly_savings_target not in (None, "")
            else None
        )

    except (TypeError, ValueError):

        monthly_savings_target = None

    save_preferences(
        user_id,
        financial_feeling,
        habit_difficulty,
        reminder_enabled,
        reminder_frequency,
        reminder_day,
        reminder_time
    )

    save_goals(user_id, goal_types, monthly_savings_target)

    create_starting_savings_goals(user_id, goal_types, monthly_savings_target)

    mark_onboarding_completed(user_id)

    return jsonify({"success": True})
