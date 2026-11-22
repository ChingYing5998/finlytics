# ==========================================================
# auth_guard.py
# Shared guard for financial-data write endpoints
# ==========================================================

from flask import jsonify

from database import is_email_verified


def verified_email_required(user_id):

    if not is_email_verified(user_id):
        return jsonify({
            "error": "Please verify your email address before saving data."
        }), 403

    return None
