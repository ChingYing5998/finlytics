# ==========================================================
# mailer.py
# Shared SMTP sending - used by password_reset.py and
# email_verification.py so the SMTP config/logic lives in one
# place instead of being duplicated per feature.
# ==========================================================

import os
import smtplib
from email.message import EmailMessage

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


def is_configured():
    return bool(MAIL_USERNAME and MAIL_PASSWORD)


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

    message = EmailMessage()
    message["Subject"] = subject
    message["From"] = MAIL_USERNAME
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
