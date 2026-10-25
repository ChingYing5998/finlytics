# ==========================================================
# auth_guard.py
# Shared guard for financial-data write endpoints
# ==========================================================
# The frontend already can't reach any of these endpoints with an
# unverified account (registering no longer logs the user in, and
# /login refuses unverified accounts) - but this app trusts whatever
# user_id a request carries rather than a real server session, so a
# request that bypasses the frontend entirely (calling the API
# directly with a known user_id) would otherwise still get through.
# This re-checks the same rule at the API layer itself.

from flask import jsonify

from database import is_email_verified


def verified_email_required(user_id):
    """
    Returns a (response, status) tuple to return immediately when the
    given account hasn't verified its email yet. Returns None when
    it's fine to proceed.
    """

    if not is_email_verified(user_id):
        return jsonify({
            "error": "Please verify your email address before saving data."
        }), 403

    return None
