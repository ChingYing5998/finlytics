# ==========================================================
# email_verification.py
# Verify Email / Resend Verification
# ==========================================================

import hashlib
import os
import secrets
from datetime import datetime, timedelta

from dotenv import load_dotenv
from flask import Blueprint, request, jsonify

load_dotenv()

from database import (
    get_valid_email_verification,
    mark_email_verification_used,
    mark_email_verified,
    create_email_verification,
    get_last_verification_sent_at,
    get_user_by_email
)
from mailer import send_email


email_verification_bp = Blueprint("email_verification", __name__)

# Matches the password reset token's lifetime - short enough that a
# leaked/old link can't be reused for long.
VERIFICATION_TOKEN_LIFETIME_MINUTES = 10

# Minimum time between two verification emails for the same account -
# enforced here server-side (the frontend's own countdown is just a
# convenience), so repeatedly hitting "resend" can't be used to spam
# an inbox or hammer the SMTP account.
RESEND_COOLDOWN_SECONDS = 60

FRONTEND_URL = os.environ.get("FRONTEND_URL", "http://localhost:5173")


def _hash_token(token):
    return hashlib.sha256(token.encode()).hexdigest()


def _send_verification_email(to_email, verify_url):

    body = (
        "Your Finlytics account has been created successfully.\n\n"
        "Please click the link below to verify your email address:\n\n"
        f"Verify your email: {verify_url}\n\n"
        "This verification link is valid for "
        f"{VERIFICATION_TOKEN_LIFETIME_MINUTES} minutes.\n\n"
        "You must verify your email before you can log in.\n\n"
        "Regards,\n"
        "Finlytics"
    )

    html_body = f"""\
<html>
  <body style="font-family: Arial, sans-serif; color: #1f2937; font-size: 15px; line-height: 1.6;">
    <p>Your Finlytics account has been created successfully.</p>
    <p>Please click the link below to verify your email address:</p>
    <p>
      <a href="{verify_url}" style="color: #2563eb; font-weight: bold;">
        Verify your email
      </a>
    </p>
    <p>
      This verification link is valid for
      {VERIFICATION_TOKEN_LIFETIME_MINUTES} minutes.
    </p>
    <p>You must verify your email before you can log in.</p>
    <p>
      Regards,<br>
      Finlytics
    </p>
  </body>
</html>
"""

    return send_email(
        to_email,
        "Verify Your Email – Finlytics",
        body,
        html_body=html_body
    )


def send_verification_for_user(user_id, email):
    """
    Creates a fresh token, saves it, and emails (or, if SMTP isn't
    configured, hands back) the verification link. Called from
    /register right after a new manual account is created, and from
    /resend-verification below - kept here rather than duplicated in
    auth.py, since both need the exact same token/email logic.

    Returns (email_sent, verify_link_path).
    """

    token = secrets.token_urlsafe(32)
    now = datetime.now()
    expires_at = now + timedelta(minutes=VERIFICATION_TOKEN_LIFETIME_MINUTES)

    create_email_verification(
        user_id,
        _hash_token(token),
        expires_at.isoformat(),
        now.isoformat()
    )

    verify_url = f"{FRONTEND_URL}/verify-email?token={token}"

    email_sent = _send_verification_email(email, verify_url)

    return email_sent, f"/verify-email?token={token}"


# ==========================================================
# Verify Email
# ==========================================================

@email_verification_bp.route("/verify-email", methods=["POST"])
def verify_email():

    data = request.get_json()

    if not data or not data.get("token"):
        return jsonify({"error": "Verification token is required."}), 400

    token = data["token"].strip()
    token_hash = _hash_token(token)

    entry = get_valid_email_verification(token_hash, datetime.now().isoformat())

    if not entry:
        return jsonify({
            "error": "This verification link is invalid or has expired."
        }), 400

    mark_email_verified(entry["user_id"])
    mark_email_verification_used(token_hash)

    return jsonify({"success": True})


# ==========================================================
# Verification Status
# ==========================================================
# Polled by the signup/login pages so the tab a user started in can
# notice on its own once they've clicked the link in another tab -
# without this, the only way to continue is to manually switch back
# and forth between the two, which is easy to lose track of. Never
# errors or reveals whether the email is registered - same shape
# whether it's unknown, unverified or a race with the token not
# landing yet, so it's safe to poll from an unauthenticated page.

@email_verification_bp.route("/verification-status", methods=["POST"])
def verification_status():

    data = request.get_json()

    if not data or not data.get("email"):
        return jsonify({"error": "Email is required."}), 400

    email = data["email"].strip().lower()

    user = get_user_by_email(email)

    return jsonify({
        "verified": bool(user and user["email_verified"])
    })


# ==========================================================
# Resend Verification Email
# ==========================================================

@email_verification_bp.route("/resend-verification", methods=["POST"])
def resend_verification():

    data = request.get_json()

    if not data or not data.get("email"):
        return jsonify({"error": "Email is required."}), 400

    email = data["email"].strip().lower()

    user = get_user_by_email(email)

    # Same generic message regardless of what's actually going on -
    # unlike /forgot-password elsewhere in this app, there's no reason
    # for this endpoint to reveal whether an email is registered.
    response = {
        "success": True,
        "message": "If that account needs verifying, a new link has been sent."
    }

    if not user or user["auth_provider"] != "manual" or user["email_verified"]:
        return jsonify(response)

    last_sent_at = get_last_verification_sent_at(user["user_id"])

    if last_sent_at:

        elapsed = (datetime.now() - datetime.fromisoformat(last_sent_at)).total_seconds()
        retry_after = RESEND_COOLDOWN_SECONDS - elapsed

        if retry_after > 0:

            retry_after = int(retry_after) + 1

            return jsonify({
                "error": (
                    "Please wait "
                    f"{retry_after} second{'s' if retry_after != 1 else ''} "
                    "before requesting another verification email."
                ),
                "retry_after_seconds": retry_after
            }), 429

    email_sent, verify_link = send_verification_for_user(user["user_id"], email)

    if not email_sent:
        response["verify_link"] = verify_link
        response["dev_note"] = (
            "Email sending isn't configured (MAIL_USERNAME/"
            "MAIL_PASSWORD not set), so the verification link is "
            "returned here directly instead of being emailed."
        )

    return jsonify(response)
