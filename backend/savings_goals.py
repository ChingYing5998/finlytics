# ==========================================================
# savings_goals.py
# Named Savings Goals (e.g. "Japan Trip") + Contributions
# ==========================================================

from datetime import date

from flask import Blueprint, request, jsonify

from auth_guard import verified_email_required
from database import (
    get_savings_goals,
    get_savings_goal_by_id,
    create_savings_goal,
    update_savings_goal,
    delete_savings_goal,
    set_goal_pause_state,
    finish_savings_goal,
    add_goal_contribution,
    get_goal_contributions
)


savings_goals_bp = Blueprint("savings_goals", __name__)


# Average weeks/days per month (365.25 / 12 days, /7 for weeks).

FREQUENCY_MULTIPLIERS = {
    "Daily": 30.44,
    "Weekly": 4.345,
    "Monthly": 1
}


def _parse_goal_fields(data):
    name = (data.get("name") or "").strip()
    icon = (data.get("icon") or "🎯").strip()
    target_date = (data.get("target_date") or "").strip()
    linked_category = (data.get("linked_category") or "").strip() or None
    contribution_frequency = (data.get("contribution_frequency") or "Monthly").strip()

    if not name:
        raise ValueError("Goal name is required.")

    if not target_date:
        raise ValueError("target_date is required.")

    if contribution_frequency not in FREQUENCY_MULTIPLIERS:
        raise ValueError("contribution_frequency must be Daily, Weekly or Monthly.")

    try:
        target_amount = float(data["target_amount"])
    except (KeyError, TypeError, ValueError):
        raise ValueError("target_amount is required.")

    if target_amount <= 0:
        raise ValueError("target_amount must be greater than 0.")

    try:
        contribution_amount = float(data["contribution_amount"])
    except (KeyError, TypeError, ValueError):
        raise ValueError("contribution_amount is required.")

    # 0 is valid: a goal already fully covered by existing savings legitimately needs no further
    # contribution.
    if contribution_amount < 0:
        raise ValueError("contribution_amount cannot be negative.")

    monthly_contribution = contribution_amount * FREQUENCY_MULTIPLIERS[contribution_frequency]

    return (
        name, icon, target_amount, target_date,
        contribution_amount, contribution_frequency, monthly_contribution,
        linked_category
    )


# ==========================================================
# List Savings Goals
# ==========================================================

@savings_goals_bp.route("/savings-goals", methods=["GET"])
def list_goals():
    user_id = request.args.get("user_id", type=int)

    if not user_id:
        return jsonify({"error": "user_id is required."}), 400

    return jsonify({
        "success": True,
        "goals": get_savings_goals(user_id)
    })


# ==========================================================
# Create Savings Goal
# ==========================================================

@savings_goals_bp.route("/savings-goals", methods=["POST"])
def create_goal():
    data = request.get_json()

    if not data:
        return jsonify({"error": "No goal data was provided."}), 400

    try:
        user_id = int(data["user_id"])
    except (KeyError, TypeError, ValueError):
        return jsonify({"error": "user_id is required."}), 400

    guard = verified_email_required(user_id)
    if guard:
        return guard

    try:
        (
            name, icon, target_amount, target_date,
            contribution_amount, contribution_frequency, monthly_contribution,
            linked_category
        ) = _parse_goal_fields(data)
    except ValueError as e:
        return jsonify({"error": str(e)}), 400

    goal_id = create_savings_goal(
        user_id, name, icon, target_amount, target_date,
        contribution_amount, contribution_frequency, monthly_contribution,
        linked_category
    )

    return jsonify({
        "success": True,
        "goal_id": goal_id
    })


# ==========================================================
# Update Savings Goal
# ==========================================================

@savings_goals_bp.route("/savings-goals/<int:goal_id>", methods=["PUT"])
def edit_goal(goal_id):
    data = request.get_json()

    if not data:
        return jsonify({"error": "No goal data was provided."}), 400

    try:
        user_id = int(data["user_id"])
    except (KeyError, TypeError, ValueError):
        return jsonify({"error": "user_id is required."}), 400

    guard = verified_email_required(user_id)
    if guard:
        return guard

    # A finished goal (Completed or Closed) is kept as a record and can no longer be edited
    current = get_savings_goal_by_id(goal_id, user_id)
    if current and current.get("status") in ("Completed", "Closed"):
        return jsonify({"error": "This goal is finished, so it can no longer be edited."}), 400

    try:
        (
            name, icon, target_amount, target_date,
            contribution_amount, contribution_frequency, monthly_contribution,
            linked_category
        ) = _parse_goal_fields(data)
    except ValueError as e:
        return jsonify({"error": str(e)}), 400

    updated = update_savings_goal(
        goal_id, user_id, name, icon, target_amount, target_date,
        contribution_amount, contribution_frequency, monthly_contribution,
        linked_category
    )

    if not updated:
        return jsonify({"error": "Savings goal not found."}), 404

    return jsonify({"success": True})


# ==========================================================
# Delete Savings Goal
# ==========================================================

@savings_goals_bp.route("/savings-goals/<int:goal_id>", methods=["DELETE"])
def remove_goal(goal_id):
    user_id = request.args.get("user_id", type=int)

    if not user_id:
        return jsonify({"error": "user_id is required."}), 400

    guard = verified_email_required(user_id)
    if guard:
        return guard

    deleted = delete_savings_goal(goal_id, user_id)

    if not deleted:
        return jsonify({"error": "Savings goal not found."}), 404

    return jsonify({"success": True})


# ==========================================================
# Pause / Resume a Savings Goal
# ==========================================================
# A paused goal takes no money (Add Money, transfers and the leftover prompt all skip it) and is
# not reminded about its planned contribution until resumed.

@savings_goals_bp.route("/savings-goals/<int:goal_id>/pause", methods=["PUT"])
def pause_goal(goal_id):
    data = request.get_json() or {}

    try:
        user_id = int(data["user_id"])
    except (KeyError, TypeError, ValueError):
        return jsonify({"error": "user_id is required."}), 400

    guard = verified_email_required(user_id)
    if guard:
        return guard

    updated = set_goal_pause_state(goal_id, user_id, paused=True)

    if not updated:
        return jsonify({"error": "Savings goal not found, or it isn't active."}), 404

    return jsonify({
        "success": True,
        "goal": get_savings_goal_by_id(goal_id, user_id)
    })


@savings_goals_bp.route("/savings-goals/<int:goal_id>/resume", methods=["PUT"])
def resume_goal(goal_id):
    data = request.get_json() or {}

    try:
        user_id = int(data["user_id"])
    except (KeyError, TypeError, ValueError):
        return jsonify({"error": "user_id is required."}), 400

    guard = verified_email_required(user_id)
    if guard:
        return guard

    updated = set_goal_pause_state(goal_id, user_id, paused=False)

    if not updated:
        return jsonify({"error": "Savings goal not found, or it isn't paused."}), 404

    return jsonify({
        "success": True,
        "goal": get_savings_goal_by_id(goal_id, user_id)
    })


# ==========================================================
# Complete / Close a Savings Goal
# ==========================================================
# Marks the goal finished and settles whatever's still saved in it - keep it there, move it to
# another goal, or free it up as part of Available Balance.

@savings_goals_bp.route("/savings-goals/<int:goal_id>/finish", methods=["POST"])
def finish_goal(goal_id):
    data = request.get_json()

    if not data:
        return jsonify({"error": "No data was provided."}), 400

    try:
        user_id = int(data["user_id"])
    except (KeyError, TypeError, ValueError):
        return jsonify({"error": "user_id is required."}), 400

    guard = verified_email_required(user_id)
    if guard:
        return guard

    new_status = data.get("status")

    if new_status not in ("Completed", "Closed"):
        return jsonify({"error": "status must be 'Completed' or 'Closed'."}), 400

    resolution = data.get("resolution")

    if resolution not in ("keep", "transfer", "return"):
        return jsonify({"error": "resolution must be 'keep', 'transfer' or 'return'."}), 400

    transfer_to_goal_id = data.get("transfer_to_goal_id")
    success, error = finish_savings_goal(
        goal_id, user_id, new_status, resolution, transfer_to_goal_id
    )

    if not success:
        return jsonify({"error": error}), 400

    return jsonify({
        "success": True,
        "goal": get_savings_goal_by_id(goal_id, user_id)
    })


# ==========================================================
# Add Money to a Savings Goal
# ==========================================================
# Recorded as a row in savings_goal_contributions, not an Expense - the user's own money moving
# into savings, not spending.

@savings_goals_bp.route("/savings-goals/<int:goal_id>/contribute", methods=["POST"])
def contribute(goal_id):
    data = request.get_json()

    if not data:
        return jsonify({"error": "No contribution data was provided."}), 400

    try:
        user_id = int(data["user_id"])
    except (KeyError, TypeError, ValueError):
        return jsonify({"error": "user_id is required."}), 400

    guard = verified_email_required(user_id)
    if guard:
        return guard

    try:
        amount = float(data["amount"])
    except (KeyError, TypeError, ValueError):
        return jsonify({"error": "amount is required."}), 400

    if amount <= 0:
        return jsonify({"error": "amount must be greater than 0."}), 400

    goal = get_savings_goal_by_id(goal_id, user_id)

    if not goal:
        return jsonify({"error": "Savings goal not found."}), 404

    # A paused goal takes no money until it is resumed
    if goal.get("status") == "Paused":
        return jsonify({"error": "This goal is paused. Resume it to add money."}), 400

    # A finished goal takes no more money
    if goal.get("status") in ("Completed", "Closed"):
        return jsonify({"error": "This goal is finished, so no more money can be added."}), 400

    contribution_date = data.get("date") or date.today().strftime("%Y-%m-%d")

    # 'Initial' is only ever set by create_goal() recording savings the user already had before
    # creating the goal -> anything else from a client is a regular top-up.
    contribution_type = "Initial" if data.get("type") == "Initial" else "Manual"
    add_goal_contribution(user_id, goal_id, amount, contribution_date, contribution_type)

    return jsonify({
        "success": True,
        "goal": get_savings_goal_by_id(goal_id, user_id)
    })


# ==========================================================
# Contribution History for a Savings Goal
# ==========================================================

@savings_goals_bp.route("/savings-goals/<int:goal_id>/contributions", methods=["GET"])
def contribution_history(goal_id):
    user_id = request.args.get("user_id", type=int)

    if not user_id:
        return jsonify({"error": "user_id is required."}), 400

    goal = get_savings_goal_by_id(goal_id, user_id)

    if not goal:
        return jsonify({"error": "Savings goal not found."}), 404

    return jsonify({
        "success": True,
        "goal": goal,
        "contributions": get_goal_contributions(goal_id, user_id)
    })