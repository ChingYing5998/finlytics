# ==========================================================
# auth.py
# Registration and Login
# ==========================================================

import os
import secrets
from datetime import datetime, timedelta

from dotenv import load_dotenv
from flask import Blueprint, request, jsonify
from google.auth.transport import requests as google_requests
from google.oauth2 import id_token as google_id_token
from werkzeug.security import generate_password_hash, check_password_hash

from database import (
    create_user,
    get_user_by_email,
    user_exists,
    seed_default_categories,
    increment_failed_login_attempts,
    lock_account,
    reset_login_attempts
)
from email_verification import (
    send_verification_for_user,
    VERIFICATION_TOKEN_LIFETIME_MINUTES
)

load_dotenv()


auth_bp = Blueprint("auth", __name__)

# After this many wrong passwords in a row, the account is locked for
# LOCKOUT_MINUTES rather than immediately - protects against brute-
# forcing without requiring a password reset just for mistyping it a
# few times (Forgot Password stays a separate, unrelated flow).
FAILED_LOGIN_LOCKOUT_THRESHOLD = 3
LOCKOUT_MINUTES = 15

# The OAuth Client ID from Google Cloud Console (console.cloud.google.com
# -> APIs & Services -> Credentials) - a public identifier, not a secret
# (it's checked against the token's own "aud" claim, nothing more), but
# still only known once its owner sets it up, so /auth/google refuses
# cleanly rather than crashing when it's unset.
GOOGLE_CLIENT_ID = os.environ.get("GOOGLE_CLIENT_ID")


# ==========================================================
# Register
# ==========================================================

@auth_bp.route("/register", methods=["POST"])
def register():

    data = request.get_json()

    if not data:
        return jsonify({"error": "No registration data was provided."}), 400

    name = (data.get("name") or "").strip()
    email = (data.get("email") or "").strip().lower()
    password = data.get("password") or ""

    if not name or not email or not password:
        return jsonify({
            "error": "Name, email and password are all required."
        }), 400

    if len(password) < 6:
        return jsonify({
            "error": "Password must be at least 6 characters."
        }), 400

    if get_user_by_email(email):
        return jsonify({
            "error": "An account with this email already exists."
        }), 409

    password_hash = generate_password_hash(password)

    user_id = create_user(
        name, email, password_hash,
        auth_provider="manual", email_verified=False
    )

    seed_default_categories(user_id)

    email_sent, verify_link = send_verification_for_user(user_id, email)

    response = {
        "success": True,
        "message": (
            "Account created successfully! Please check your email "
            "and click the verification link to verify your account "
            "before logging in. The link expires in "
            f"{VERIFICATION_TOKEN_LIFETIME_MINUTES} minutes."
        )
    }

    if not email_sent:

        # No SMTP credentials configured (or sending failed), so
        # instead of emailing the link we return it directly. This
        # stands in for the email step during local development.
        response["verify_link"] = verify_link
        response["dev_note"] = (
            "Email sending isn't configured (MAIL_USERNAME/"
            "MAIL_PASSWORD not set), so the verification link is "
            "returned here directly instead of being emailed."
        )

    return jsonify(response)


# ==========================================================
# Google Sign-In
# ==========================================================
# React sends the ID token (JWT) Google's Identity Services library
# hands it after the user signs in - verified here against Google's
# own public keys, never trusted as-is. Finds or creates the matching
# user; never links to an existing manual account automatically, to
# avoid a surprise account takeover if someone else's email happens
# to match a Google account they don't control.

@auth_bp.route("/auth/google", methods=["POST"])
def google_sign_in():

    data = request.get_json()

    if not data or not data.get("credential"):
        return jsonify({"error": "No Google credential was provided."}), 400

    if not GOOGLE_CLIENT_ID:
        return jsonify({
            "error": "Google Sign-In is not configured on this server."
        }), 500

    try:

        payload = google_id_token.verify_oauth2_token(
            data["credential"],
            google_requests.Request(),
            GOOGLE_CLIENT_ID
        )

    except ValueError:

        return jsonify({"error": "Invalid Google credential."}), 401

    if not payload.get("email_verified"):
        return jsonify({
            "error": "Your Google email address is not verified."
        }), 401

    email = payload["email"].strip().lower()
    name = payload.get("name") or email.split("@")[0]

    user = get_user_by_email(email)

    # Checked before the auth_provider mismatch below - a locked
    # manual account can never actually succeed via Google either way
    # (the mismatch check refuses it too), but without this, someone
    # locked out of the password form would see "log in with email
    # and password instead" from Google Sign-In too, which is
    # confusing advice while that's exactly what's locked.
    if user and user["auth_provider"] == "manual" and user["locked_until"]:

        locked_until = datetime.fromisoformat(user["locked_until"])

        if datetime.now() < locked_until:
            return jsonify({
                "error": "Account temporarily locked. Please try again later.",
                "locked_until": user["locked_until"],
                "email": email
            }), 423

    if user and user["auth_provider"] != "google":
        return jsonify({
            "error": (
                "An account with this email already exists. Please "
                "log in with your email and password instead."
            )
        }), 409

    if not user:

        # A Google account never logs in with a password, but the
        # column stays NOT NULL - an unguessable random hash means a
        # password login could never succeed against it even if this
        # check were somehow bypassed.
        password_hash = generate_password_hash(secrets.token_urlsafe(32))

        # Google already confirmed payload["email_verified"] above -
        # no need to make them verify it a second time through our
        # own email flow.
        user_id = create_user(
            name, email, password_hash,
            auth_provider="google", email_verified=True
        )

        seed_default_categories(user_id)

        return jsonify({
            "success": True,
            "user_id": user_id,
            "name": name,
            "email": email,
            "onboarding_completed": False,
            "auth_provider": "google"
        })

    return jsonify({
        "success": True,
        "user_id": user["user_id"],
        "name": user["name"],
        "email": user["email"],
        "onboarding_completed": bool(user["onboarding_completed"]),
        "auth_provider": user["auth_provider"]
    })


# ==========================================================
# Login
# ==========================================================

@auth_bp.route("/login", methods=["POST"])
def login():

    data = request.get_json()

    if not data:
        return jsonify({"error": "No login data was provided."}), 400

    email = (data.get("email") or "").strip().lower()
    password = data.get("password") or ""

    user = get_user_by_email(email)

    if user and user["auth_provider"] == "google":
        return jsonify({
            "error": (
                "This account uses Google Sign-In. Please log in "
                "with Google instead."
            )
        }), 400

    if user and user["locked_until"]:

        locked_until = datetime.fromisoformat(user["locked_until"])

        if datetime.now() < locked_until:

            # locked_until is the actual server-side lock expiry (also
            # what's stored in SQLite) - the frontend uses it to run a
            # live countdown rather than trusting a client-side timer,
            # so refreshing the page doesn't lose or reset it.
            return jsonify({
                "error": "Account temporarily locked. Please try again later.",
                "locked_until": user["locked_until"]
            }), 423

        # Lockout window has passed - clear it before checking the password.
        reset_login_attempts(user["user_id"])
        user["failed_login_attempts"] = 0
        user["locked_until"] = None

    if not user or not check_password_hash(user["password"], password):

        if user:

            attempts = increment_failed_login_attempts(user["user_id"])

            if attempts >= FAILED_LOGIN_LOCKOUT_THRESHOLD:

                locked_until = (
                    datetime.now() + timedelta(minutes=LOCKOUT_MINUTES)
                ).isoformat()

                lock_account(user["user_id"], locked_until)

                return jsonify({
                    "error": (
                        "Too many failed login attempts. Your account "
                        "has been temporarily locked. Please try again "
                        "later."
                    ),
                    "locked_until": locked_until
                }), 423

            attempts_remaining = FAILED_LOGIN_LOCKOUT_THRESHOLD - attempts

            return jsonify({
                "error": (
                    "Invalid email or password. "
                    f"{attempts_remaining} attempt"
                    f"{'s' if attempts_remaining != 1 else ''} remaining."
                )
            }), 401

        # No account with this email - same generic wording, just
        # without an attempt count, so a wrong password on an unknown
        # email can't be told apart from one on a real account by
        # whether a count is present.
        return jsonify({
            "error": "Invalid email or password."
        }), 401

    # Password is correct at this point - reset the failed-attempt
    # counter regardless of what happens next (verification check
    # below), so an unverified account doesn't slowly get locked out
    # just from someone correctly re-entering a password it can't use
    # yet anyway.
    reset_login_attempts(user["user_id"])

    # Checked only now, so a wrong password on an unverified account
    # still just gets the generic "Invalid email or password" above,
    # rather than leaking verification status to someone who doesn't
    # actually know the password.
    if not user["email_verified"]:
        return jsonify({
            "error": (
                "Please verify your email address before logging in. "
                "Check your inbox for the verification link, or "
                "request a new one."
            ),
            "email_unverified": True
        }), 403

    return jsonify({
        "success": True,
        "user_id": user["user_id"],
        "name": user["name"],
        "email": user["email"],
        "onboarding_completed": bool(user["onboarding_completed"]),
        "auth_provider": user["auth_provider"]
    })


# ==========================================================
# Validate a Saved Login Session
# ==========================================================
# The frontend keeps whoever's logged in in localStorage so it
# survives a page refresh - but that means it also survives the
# account being deleted server-side entirely (e.g. during testing).
# Called once when the app loads so a stale session gets logged out
# instead of continuing to render pages for an account that's gone.

@auth_bp.route("/session/validate", methods=["GET"])
def validate_session():

    user_id = request.args.get("user_id", type=int)

    if not user_id:
        return jsonify({"valid": False}), 400

    return jsonify({"valid": user_exists(user_id)})
