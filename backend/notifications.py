# ==========================================================
# notifications.py
# Persisted Notifications (e.g. a savings goal reaching target)
# ==========================================================
# Separate from the Dashboard's budget/balance alerts, which stay
# purely computed client-side from numbers it already has on every
# render - these are actual events, created once in the backend at
# the moment they happen (see database.py's _create_notification()).

from flask import Blueprint, request, jsonify

from database import (
    get_notifications,
    mark_all_notifications_read,
    mark_notification_read
)


notifications_bp = Blueprint("notifications", __name__)


@notifications_bp.route("/notifications", methods=["GET"])
def view_notifications():

    user_id = request.args.get("user_id", type=int)

    if not user_id:
        return jsonify({"error": "user_id is required."}), 400

    return jsonify({
        "success": True,
        "notifications": get_notifications(user_id)
    })


@notifications_bp.route("/notifications/read-all", methods=["PUT"])
def read_all_notifications():

    data = request.get_json() or {}

    try:
        user_id = int(data["user_id"])

    except (KeyError, TypeError, ValueError):
        return jsonify({"error": "user_id is required."}), 400

    mark_all_notifications_read(user_id)

    return jsonify({"success": True})


@notifications_bp.route("/notifications/<int:notification_id>/read", methods=["PUT"])
def read_notification(notification_id):

    data = request.get_json() or {}

    try:
        user_id = int(data["user_id"])

    except (KeyError, TypeError, ValueError):
        return jsonify({"error": "user_id is required."}), 400

    mark_notification_read(notification_id, user_id)

    return jsonify({"success": True})
