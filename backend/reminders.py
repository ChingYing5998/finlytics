# ==========================================================
# reminders.py
# "Log your expenses" reminder emails, sent at the time each user
# chose in Settings -> Expense Reminders (daily, every 3 days
# or weekly). Nothing here runs because a user clicked something -
# run_due_reminders() is called on a timer: every 5 minutes by the
# background thread started in app.py, and/or by an external
# scheduler (e.g. cron-job.org) calling /reminders/run, which keeps
# reminders working on hosts that put the server to sleep.
# ==========================================================

import os
import threading
import time
from datetime import datetime, timedelta

from flask import Blueprint, request, jsonify

from database import get_connection
from mailer import send_email, is_configured


reminders_bp = Blueprint("reminders", __name__)

# Reminder times are the user's local time - the server itself may run
# in UTC (Render does), so "now" is worked out in this time zone.
REMINDER_TIMEZONE = os.environ.get("REMINDER_TIMEZONE", "Asia/Kuala_Lumpur")
FRONTEND_URL = os.environ.get("FRONTEND_URL", "http://localhost:5173")
CHECK_EVERY_SECONDS = 5 * 60

# How far back "have you logged anything?" looks for each frequency
LOOKBACK_DAYS = {"daily": 1, "every_3_days": 3, "weekly": 7}


def _local_now():

    try:
        from zoneinfo import ZoneInfo
        return datetime.now(ZoneInfo(REMINDER_TIMEZONE)).replace(tzinfo=None)
    except Exception:
        return datetime.now()


def ensure_reminder_columns():

    connection = get_connection()

    try:
        connection.execute("ALTER TABLE user_preferences ADD COLUMN last_reminded_on TEXT")
        connection.commit()
    except Exception:
        pass  # already there

    connection.close()


def _is_due(pref, now):

    frequency = pref["reminder_frequency"]
    reminder_time = pref["reminder_time"] or "20:00"
    today = now.date()

    try:
        hour, minute = (int(part) for part in reminder_time.split(":")[:2])
    except ValueError:
        hour, minute = 20, 0

    if (now.hour, now.minute) < (hour, minute):
        return False

    last = pref["last_reminded_on"]

    if last == today.isoformat():
        return False

    if frequency == "weekly":
        return now.strftime("%A") == (pref["reminder_day"] or "Sunday")

    if frequency == "every_3_days" and last:
        try:
            last_date = datetime.strptime(last, "%Y-%m-%d").date()
        except ValueError:
            return True
        return (today - last_date).days >= 3

    return frequency in LOOKBACK_DAYS


def _send_reminder(user, frequency):

    period = {"daily": "today", "every_3_days": "in the last 3 days", "weekly": "this week"}[frequency]
    first_name = (user["name"] or "there").split(" ")[0]
    link = f"{FRONTEND_URL}/expenses"

    body = (
        f"Hi {first_name},\n\n"
        f"You haven't logged any expenses {period}. Recording your spending regularly keeps "
        f"your budgets and your AI spending analysis accurate.\n\n"
        f"Log your expenses: {link}\n\n"
        "You can change or turn off these reminders in Finlytics -> Settings -> "
        "Expense Reminders.\n\n- Finlytics"
    )

    html_body = (
        f"<p>Hi {first_name},</p>"
        f"<p>You haven't logged any expenses {period}. Recording your spending regularly keeps "
        f"your budgets and your AI spending analysis accurate.</p>"
        f"<p><a href=\"{link}\">Log your expenses</a></p>"
        "<p style=\"color:#5b7185;font-size:13px\">You can change or turn off these reminders in "
        "Finlytics &rarr; Settings &rarr; Expense Reminders.</p>"
    )

    return send_email(user["email"], "Reminder: time to log your expenses", body, html_body)


def run_due_reminders(now=None):

    """Sends every reminder that is due right now. Returns how many were sent."""

    if not is_configured():
        return 0

    now = now or _local_now()
    today = now.date().isoformat()
    sent = 0

    connection = get_connection()
    cursor = connection.cursor()

    cursor.execute("""
        SELECT p.user_id, p.reminder_frequency, p.reminder_day, p.reminder_time,
            p.last_reminded_on, u.name, u.email
        FROM user_preferences p
        JOIN users u ON u.user_id = p.user_id
        WHERE p.reminder_enabled = 1 AND p.reminder_frequency != 'off'
    """)

    candidates = [dict(row) for row in cursor.fetchall()]

    for pref in candidates:

        if not _is_due(pref, now):
            continue

        frequency = pref["reminder_frequency"]
        since = (now.date() - timedelta(days=LOOKBACK_DAYS[frequency] - 1)).isoformat()

        cursor.execute("""
            SELECT 1 FROM expenses
            WHERE user_id = ? AND type = 'Expense' AND expense_date >= ?
            LIMIT 1
        """, (pref["user_id"], since))

        if cursor.fetchone():
            continue  # they've already logged something - no reminder needed

        # Claim today's reminder first, so two checks running at the
        # same time can't both email the same user
        cursor.execute("""
            UPDATE user_preferences SET last_reminded_on = ?
            WHERE user_id = ? AND (last_reminded_on IS NULL OR last_reminded_on != ?)
        """, (today, pref["user_id"], today))
        connection.commit()

        if cursor.rowcount == 0:
            continue

        if _send_reminder(pref, frequency):
            sent += 1
            print(f"[reminders] Sent a reminder email to {pref['email']}", flush=True)
        else:
            # Sending failed (e.g. SMTP problem) - give today back so the
            # next check tries again instead of skipping the user all day
            cursor.execute("""
                UPDATE user_preferences SET last_reminded_on = ?
                WHERE user_id = ?
            """, (pref["last_reminded_on"], pref["user_id"]))
            connection.commit()

    connection.close()

    return sent


def start_reminder_thread():

    """Checks for due reminders every 5 minutes while the server is running."""

    if not is_configured():
        print("[reminders] MAIL_USERNAME / MAIL_PASSWORD not set - reminder emails are off.", flush=True)
    else:
        print(f"[reminders] Checking for due reminders every {CHECK_EVERY_SECONDS // 60} minutes "
              f"({REMINDER_TIMEZONE} time).", flush=True)

    def loop():
        while True:
            try:
                run_due_reminders()
            except Exception as error:
                print(f"[reminders] Check failed: {error}", flush=True)
            time.sleep(CHECK_EVERY_SECONDS)

    threading.Thread(target=loop, daemon=True, name="reminders").start()


# "Send me a test email" in Settings - sends the reminder email to
# the user straight away, so they can check emails reach their inbox
# without waiting for their reminder time.
@reminders_bp.route("/reminders/test", methods=["POST"])
def send_test_reminder():

    data = request.get_json(silent=True) or {}
    user_id = data.get("user_id")

    if not is_configured():
        return jsonify({"error": "Email isn't set up on the server (MAIL_USERNAME / MAIL_PASSWORD)."}), 503

    connection = get_connection()
    user = connection.execute(
        "SELECT name, email FROM users WHERE user_id = ?", (user_id,)
    ).fetchone()
    connection.close()

    if not user:
        return jsonify({"error": "User not found."}), 404

    if not _send_reminder(dict(user), "daily"):
        return jsonify({"error": "The email couldn't be sent. Check the server log for the reason."}), 502

    return jsonify({"success": True, "email": user["email"]})


# For an external scheduler (e.g. cron-job.org every 15 minutes) on
# hosts that sleep when idle - each call wakes the server and sends
# whatever is due. Protected by REMINDER_CRON_KEY so only that
# scheduler can trigger it; with no key set the route is disabled.
@reminders_bp.route("/reminders/run", methods=["GET", "POST"])
def run_reminders_route():

    expected_key = os.environ.get("REMINDER_CRON_KEY")

    if not expected_key or request.args.get("key") != expected_key:
        return jsonify({"error": "Not allowed."}), 403

    return jsonify({"success": True, "sent": run_due_reminders()})
