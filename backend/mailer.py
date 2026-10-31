# ==========================================================
# mailer.py
# Shared SMTP sending - used by password_reset.py and
# email_verification.py so the SMTP config/logic lives in one
# place instead of being duplicated per feature.
# ==========================================================

import json
import os
import smtplib
import urllib.error
import urllib.request
from email.message import EmailMessage
from email.utils import formataddr

from dotenv import load_dotenv

# Loads backend/.env into the process environment for local
# development (Render sets MAIL_USERNAME etc. directly as platform
# environment variables, so this is a no-op in production - it only
# does something when a .env file actually exists).
load_dotenv()

MAIL_SERVER = os.environ.get("MAIL_SERVER", "smtp.gmail.com")
MAIL_PORT = int(os.environ.get("MAIL_PORT", "587"))
MAIL_USERNAME = os.environ.get("MAIL_USERNAME")
MAIL_PASSWORD = os.environ.get("MAIL_PASSWORD")

# Render's free plan blocks outbound SMTP (ports 25/465/587), so Gmail
# SMTP can't work there. With BREVO_API_KEY set, emails go through
# Brevo's HTTPS API instead (port 443, which isn't blocked). The sender
# is MAIL_FROM (or MAIL_USERNAME) - it must be a sender verified in
# Brevo (Senders, Domains & Dedicated IPs -> Senders).
BREVO_API_KEY = os.environ.get("BREVO_API_KEY")
MAIL_FROM = os.environ.get("MAIL_FROM") or MAIL_USERNAME
MAIL_FROM_NAME = os.environ.get("MAIL_FROM_NAME", "Finlytics")


def is_configured():
    if BREVO_API_KEY:
        return bool(MAIL_FROM)
    return bool(MAIL_USERNAME and MAIL_PASSWORD)


def _send_with_brevo(to_email, subject, body, html_body):

    payload = {
        "sender": {"name": MAIL_FROM_NAME, "email": MAIL_FROM},
        "to": [{"email": to_email}],
        "subject": subject,
        "textContent": body
    }

    if html_body:
        payload["htmlContent"] = html_body

    request = urllib.request.Request(
        "https://api.brevo.com/v3/smtp/email",
        data=json.dumps(payload).encode("utf-8"),
        headers={
            "api-key": BREVO_API_KEY,
            "Content-Type": "application/json",
            "Accept": "application/json"
        },
        method="POST"
    )

    try:

        with urllib.request.urlopen(request, timeout=15) as response:
            return 200 <= response.status < 300

    except urllib.error.HTTPError as error:

        print(f"[mailer] Brevo refused the email to {to_email}: "
              f"{error.code} {error.read().decode('utf-8', 'replace')}")

        return False

    except Exception as error:

        print(f"[mailer] Failed to send email to {to_email} via Brevo: {error}")

        return False


def send_email(to_email, subject, body, html_body=None):
    """
    Returns True if the email was actually sent. Returns False (never
    raises) whenever SMTP isn't configured or sending fails, so callers
    can fall back to a dev-mode link-in-response behaviour instead of
    failing the whole request.

    `body` is the plain-text version, always sent and used as the
    fallback by mail clients that don't render HTML. When `html_body`
    is also given, the two are sent together (multipart/alternative)
    so the emailed link can show as clickable text (e.g. "Reset your
    password") instead of a raw URL.
    """

    if not is_configured():
        return False

    if BREVO_API_KEY:
        return _send_with_brevo(to_email, subject, body, html_body)

    message = EmailMessage()
    message["Subject"] = subject
    # Shown in the inbox as "Finlytics" rather than the bare address
    message["From"] = formataddr((MAIL_FROM_NAME, MAIL_USERNAME))
    message["To"] = to_email
    message.set_content(body)

    if html_body:
        message.add_alternative(html_body, subtype="html")

    try:

        with smtplib.SMTP(MAIL_SERVER, MAIL_PORT, timeout=10) as server:
            server.starttls()
            server.login(MAIL_USERNAME, MAIL_PASSWORD)
            server.send_message(message)

        return True

    except Exception as error:

        # Printed rather than silently swallowed - MAIL_USERNAME/
        # MAIL_PASSWORD being set but wrong (or the SMTP connection
        # being blocked) would otherwise look identical to not having
        # configured email at all, from the API response alone.
        print(f"[mailer] Failed to send email to {to_email}: {error}")

        return False
