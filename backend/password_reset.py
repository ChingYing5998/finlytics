# ==========================================================
# password_reset.py
# Forgot Password / Reset Password
# ==========================================================

import hashlib
import os
import secrets
from datetime import datetime, timedelta

from dotenv import load_dotenv
from flask import Blueprint, request, jsonify
from werkzeug.security import generate_password_hash

# Loads backend/.env into the process environment for local
# development (Render sets MAIL_USERNAME etc. directly as platform
# environment variables, so this is a no-op in production - it only
# does something when a .env file actually exists). Called here,
# before the os.environ.get() calls below, since those read their
# values once at import time.
load_dotenv()

from database import (
    get_user_by_email,
    create_password_reset,
    get_valid_password_reset,
    mark_password_reset_used,
    update_user_password
)
from mailer import send_email


password_reset_bp = Blueprint("password_reset", __name__)

# Short enough that a leaked/old link can't be reused for long, long
# enough to open the email and reset the password.
RESET_TOKEN_LIFETIME_MINUTES = 10

FRONTEND_URL = os.environ.get("FRONTEND_URL", "http://localhost:5173")


def _hash_token(token):
    # Only the hash is ever stored - the raw token exists solely in the
    # emailed link, so a stolen database alone doesn't hand out valid
    # reset links.
    return hashlib.sha256(token.encode()).hexdigest()


def _send_reset_email(to_email, reset_url):

    body = (
        "We received a request to reset the password for your "
        "account.\n\n"
        "Click the link below to create a new password:\n\n"
        f"Reset your password: {reset_url}\n\n"
        "This password reset link is valid for "
        f"{RESET_TOKEN_LIFETIME_MINUTES} minutes and can only be used "
        "once.\n\n"
        "If you did not request a password reset, you can safely "
        "ignore this email.\n\n"
        "Regards,\n"
        "Finlytics"
    )

    html_body = f"""\
<html>
  <body style="font-family: Arial, sans-serif; color: #1f2937; font-size: 15px; line-height: 1.6;">
    <p>We received a request to reset the password for your account.</p>
    <p>Click the link below to create a new password:</p>
    <p>
      <a href="{reset_url}" style="color: #2563eb; font-weight: bold;">
        Reset your password
      </a>
    </p>
    <p>
      This password reset link is valid for
      {RESET_TOKEN_LIFETIME_MINUTES} minutes and can only be used once.
    </p>
    <p>
      If you did not request a password reset, you can safely ignore
      this email.
    </p>
    <p>
      Regards,<br>
      Finlytics
    </p>
  </body>
</html>
"""

    return send_email(
        to_email,
        "Reset Your Password – Finlytics",
        body,
        html_body=html_body
    )


# ==========================================================
# Forgot Password
# ==========================================================

@password_reset_bp.route("/forgot-password", methods=["POST"])
def forgot_password():

    data = request.get_json()

    if not data:
        return jsonify({"error": "No email was provided."}), 400

    email = (data.get("email") or "").strip().lower()

    if not email:
        return jsonify({"error": "Email is required."}), 400

    user = get_user_by_email(email)

    # Deliberately reveals whether the email is registered, rather than
    # the generic "if an account exists..." wording - a documented
    # tradeoff acceptable for this FYP prototype (see the comment on
    # RESET_TOKEN_LIFETIME_MINUTES for the same kind of tradeoff note).
    # A production system serving the public would use the generic
    # message instead, so this isn't usable to enumerate registered
    # emails.
    if not user:
        return jsonify({
            "error": "No account was found with this email address. "
                     "Please check your email and try again."
        }), 404

    if user["auth_provider"] == "google":
        return jsonify({
            "error": (
                "This account uses Google Sign-In and does not have "
                "a password to reset. Please log in with Google "
                "instead."
            )
        }), 400

    # An unverified account can't log in even after its password is
    # reset (that check happens separately in /login), so resetting
    # now would just be a dead end - send them to verify first instead.
    if not user["email_verified"]:
        return jsonify({
            "error": (
                "Your email address has not been verified yet. "
                "Please verify your email address before resetting "
                "your password."
            ),
            "email_unverified": True
        }), 403

    token = secrets.token_urlsafe(32)
    now = datetime.now()
    expires_at = now + timedelta(minutes=RESET_TOKEN_LIFETIME_MINUTES)

    create_password_reset(
        user["user_id"],
        _hash_token(token),
        expires_at.isoformat(),
        now.isoformat()
    )

    reset_url = f"{FRONTEND_URL}/reset-password?token={token}"

    email_sent = _send_reset_email(email, reset_url)

    response = {
        "success": True,
        "message": (
            "Reset link has been sent to your email. Please check "
            f"your inbox. The link is valid for "
            f"{RESET_TOKEN_LIFETIME_MINUTES} minutes."
        )
    }

    if not email_sent:

        # No SMTP credentials configured (or sending failed), so
        # instead of emailing the link we return it directly. This
        # stands in for the email step during local development.
        response["reset_link"] = f"/reset-password?token={token}"
        response["dev_note"] = (
            "Email sending isn't configured (MAIL_USERNAME/"
            "MAIL_PASSWORD not set), so the reset link is returned "
            "here directly instead of being emailed."
        )

    return jsonify(response)


# ==========================================================
# Reset Password
# ==========================================================

@password_reset_bp.route("/reset-password", methods=["POST"])
def reset_password():

    data = request.get_json()

    if not data:
        return jsonify({"error": "No reset data was provided."}), 400

    token = (data.get("token") or "").strip()
    new_password = data.get("new_password") or ""

    if not token:
        return jsonify({"error": "Reset token is required."}), 400

    if len(new_password) < 6:
        return jsonify({
            "error": "Password must be at least 6 characters."
        }), 400

    token_hash = _hash_token(token)

    reset_entry = get_valid_password_reset(token_hash, datetime.now().isoformat())

    if not reset_entry:
        return jsonify({
            "error": "This reset link is invalid or has expired."
        }), 400

    password_hash = generate_password_hash(new_password)

    update_user_password(reset_entry["user_id"], password_hash)
    mark_password_reset_used(token_hash)

    return jsonify({"success": True})
