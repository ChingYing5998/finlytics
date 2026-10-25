# ==========================================================
# onboarding.py
# New-user Onboarding (feeling, goals, habits, reminder)
# ==========================================================

from flask import Blueprint, request, jsonify

from auth_guard import verified_email_required
from database import (
    save_preferences,
    save_goals,
    get_goals,
    mark_onboarding_completed
)


onboarding_bp = Blueprint("onboarding", __name__)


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

    mark_onboarding_completed(user_id)

    return jsonify({"success": True})
