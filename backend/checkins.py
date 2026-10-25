# ==========================================================
# checkins.py
# Daily Check-In
# ==========================================================

from datetime import date, datetime

from flask import Blueprint, request, jsonify

from database import set_checkin, get_checkin_history


checkins_bp = Blueprint("checkins", __name__)


# ==========================================================
# Mark Today's Check-In As Done
# ==========================================================

@checkins_bp.route("/checkins", methods=["POST"])
def create_checkin():

    data = request.get_json()

    if not data:
        return jsonify({"error": "No check-in data was provided."}), 400

    try:
        user_id = int(data["user_id"])

    except (KeyError, TypeError, ValueError):
        return jsonify({"error": "user_id is required."}), 400

    today = date.today().strftime("%Y-%m-%d")
    now = datetime.now().strftime("%H:%M")

    set_checkin(user_id, today, now)

    return jsonify({"success": True})


# ==========================================================
# Check-In History
# ==========================================================

@checkins_bp.route("/checkins", methods=["GET"])
def view_checkins():

    user_id = request.args.get("user_id", type=int)

    if not user_id:
        return jsonify({"error": "user_id is required."}), 400

    days = request.args.get("days", default=14, type=int)

    history = get_checkin_history(user_id, days)

    today = date.today().strftime("%Y-%m-%d")

    today_completed = any(
        row["checkin_date"] == today for row in history
    )

    return jsonify({
        "success": True,
        "today": today,
        "today_completed": today_completed,
        "history": history
    })
