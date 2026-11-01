# ==========================================================
# database.py
# SQLite Database for Personal Finance Management System
# ==========================================================

import sqlite3
import os
from datetime import datetime, date, timedelta


# ==========================================================
# Database Location
# ==========================================================

BASE_DIR = os.path.dirname(
    os.path.dirname(
        os.path.abspath(__file__)
    )
)

DATABASE_PATH = os.path.join(
    BASE_DIR,
    "finance.db"
)


# ==========================================================
# Create Database Connection
# ==========================================================

def get_connection():

    connection = sqlite3.connect(
        DATABASE_PATH
    )

    connection.row_factory = sqlite3.Row

    return connection


# ==========================================================
# Create Database Tables
# ==========================================================

def create_tables():

    connection = get_connection()

    cursor = connection.cursor()


    # ======================================================
    # Users Table
    # ======================================================

    cursor.execute("""
        CREATE TABLE IF NOT EXISTS users (

            user_id INTEGER PRIMARY KEY AUTOINCREMENT,

            name TEXT NOT NULL,

            email TEXT UNIQUE NOT NULL,

            password TEXT NOT NULL
        )
    """)


    # ======================================================
    # Financial Data Table
    # ======================================================

    cursor.execute("""
        CREATE TABLE IF NOT EXISTS financial_data (

            financial_id INTEGER PRIMARY KEY AUTOINCREMENT,

            user_id INTEGER,

            Income REAL NOT NULL,

            Desired_Savings REAL NOT NULL,

            Rent REAL NOT NULL,

            Groceries REAL NOT NULL,

            Transport REAL NOT NULL,

            Utilities REAL NOT NULL,

            Entertainment REAL NOT NULL,

            Eating_Out REAL NOT NULL,

            FOREIGN KEY (user_id)
                REFERENCES users(user_id)
        )
    """)


    # Miscellaneous added after financial_data already existed in
    # some databases, so it's a migration too - see
    # get_expense_totals_for_ml() for how it's computed.

    try:

        cursor.execute(
            "ALTER TABLE financial_data ADD COLUMN Miscellaneous REAL DEFAULT 0"
        )

    except sqlite3.OperationalError:

        pass


    # Feature Set E: Healthcare, Education, Insurance and
    # Loan_Repayment are model inputs, so they are saved on their own
    # (older rows have 0 here - their amounts are in Miscellaneous).

    for column in ("Healthcare", "Education", "Insurance", "Loan_Repayment"):

        try:

            cursor.execute(
                f"ALTER TABLE financial_data ADD COLUMN {column} REAL DEFAULT 0"
            )

        except sqlite3.OperationalError:

            pass


    # month ("YYYY-MM") - which month's real transactions this row
    # aggregates, for a /analyse run. NULL for a hypothetical /predict
    # run (manual entry or "Try Suggested Plan"), which isn't tied to
    # any real month's data.

    try:

        cursor.execute(
            "ALTER TABLE financial_data ADD COLUMN month TEXT"
        )

    except sqlite3.OperationalError:

        pass


    # ======================================================
    # Predictions Table
    # ======================================================

    cursor.execute("""
        CREATE TABLE IF NOT EXISTS predictions (

            prediction_id INTEGER PRIMARY KEY AUTOINCREMENT,

            user_id INTEGER,

            financial_id INTEGER,

            spending_behaviour TEXT NOT NULL,

            Healthy_probability REAL,

            Moderate_probability REAL,

            Unhealthy_probability REAL,

            FOREIGN KEY (user_id)
                REFERENCES users(user_id),

            FOREIGN KEY (financial_id)
                REFERENCES financial_data(financial_id)
        )
    """)


    # created_at added after predictions already existed in some
    # databases, so it's a migration too.

    try:

        cursor.execute(
            "ALTER TABLE predictions ADD COLUMN created_at TEXT"
        )

    except sqlite3.OperationalError:

        pass


    # ======================================================
    # SHAP Explanations Table
    # ======================================================

    cursor.execute("""
        CREATE TABLE IF NOT EXISTS shap_explanations (

            shap_id INTEGER PRIMARY KEY AUTOINCREMENT,

            prediction_id INTEGER,

            Savings_Rate REAL,

            Expense_Ratio REAL,

            Essential_Spending_Ratio REAL,

            FOREIGN KEY (prediction_id)
                REFERENCES predictions(prediction_id)
        )
    """)


    # ======================================================
    # Recommendations Table
    # ======================================================

    cursor.execute("""
        CREATE TABLE IF NOT EXISTS recommendations (

            recommendation_id INTEGER PRIMARY KEY AUTOINCREMENT,

            prediction_id INTEGER,

            recommendation TEXT NOT NULL,

            FOREIGN KEY (prediction_id)
                REFERENCES predictions(prediction_id)
        )
    """)


    # ======================================================
    # Expenses Table
    # ======================================================

    cursor.execute("""
        CREATE TABLE IF NOT EXISTS expenses (

            expense_id INTEGER PRIMARY KEY AUTOINCREMENT,

            user_id INTEGER NOT NULL,

            expense_date TEXT NOT NULL,

            category TEXT NOT NULL,

            description TEXT,

            amount REAL NOT NULL,

            FOREIGN KEY (user_id)
                REFERENCES users(user_id)
        )
    """)


    # type ('Expense' or 'Income') added after expenses already
    # existed in some databases, so it's a migration too.

    try:

        cursor.execute(
            "ALTER TABLE expenses ADD COLUMN type TEXT NOT NULL DEFAULT 'Expense'"
        )

    except sqlite3.OperationalError:

        pass


    # goal_id: legacy column from when goal contributions were
    # recorded as rows in expenses. No longer written to - a
    # contribution is now a row in savings_goal_contributions -
    # but kept so the one-time backfill below can still find and
    # migrate any contributions an older version of this app left
    # here as 'Goal Contribution' rows.

    try:

        cursor.execute(
            "ALTER TABLE expenses ADD COLUMN goal_id INTEGER"
        )

    except sqlite3.OperationalError:

        pass


    # funded_by_goal_id: set when this Expense was paid (fully or
    # partly - see funded_amount) using money already saved in a goal
    # (e.g. booking the Korea Trip using money saved in the Korea
    # Trip goal), rather than out of this month's income. The
    # expense still counts normally towards Spending Overview - it
    # was real spending - and add_expense() also records a matching
    # negative-amount 'Withdrawal' row in savings_goal_contributions,
    # which nets against this same amount in the Dashboard's
    # Available Balance so the money saved for it isn't subtracted a
    # second time when it's actually spent. It's deliberately
    # excluded from Expense Ratio and the other ML features though
    # (see get_expense_totals_for_ml()) - that money didn't come from
    # this month's income, so counting it there would overstate how
    # much of the user's current income went to spending.

    try:

        cursor.execute(
            "ALTER TABLE expenses ADD COLUMN funded_by_goal_id INTEGER"
        )

    except sqlite3.OperationalError:

        pass


    # funded_amount: how much of this expense's amount was actually
    # covered by the goal - may be less than amount when the goal
    # didn't have enough saved (a split payment: part from savings,
    # part from income). NULL when funded_by_goal_id is NULL.

    try:

        cursor.execute(
            "ALTER TABLE expenses ADD COLUMN funded_amount REAL"
        )

    except sqlite3.OperationalError:

        pass

    # Essential/Discretionary tag, set by the user per expense row.
    # NULL for existing rows and for Income entries, where the
    # distinction doesn't apply.

    try:

        cursor.execute(
            "ALTER TABLE expenses ADD COLUMN spending_type TEXT"
        )

    except sqlite3.OperationalError:

        pass


    # ======================================================
    # Categories Table
    # ======================================================
    # ml_mapping is one of the six spending categories the ML
    # model's Feature Set C was trained on (Rent, Groceries,
    # Transport, Utilities, Entertainment, Eating_Out). Categories
    # without a mapping (custom ones, plus built-ins like Healthcare
    # or Education) still count towards total spending but fold
    # into "Miscellaneous" rather than a dedicated model feature -
    # see get_expense_totals_for_ml().

    cursor.execute("""
        CREATE TABLE IF NOT EXISTS categories (

            category_id INTEGER PRIMARY KEY AUTOINCREMENT,

            user_id INTEGER NOT NULL,

            type TEXT NOT NULL,

            name TEXT NOT NULL,

            icon TEXT,

            ml_mapping TEXT,

            is_default INTEGER NOT NULL DEFAULT 0,

            UNIQUE (user_id, type, name),

            FOREIGN KEY (user_id)
                REFERENCES users(user_id)
        )
    """)

    # spending_type: Essential/Discretionary, set once per category
    # rather than asked on every expense - Income categories leave it
    # NULL, where the distinction doesn't apply. Added after the
    # table already existed, so it's a migration rather than part of
    # CREATE TABLE, with a one-time backfill of the default
    # classification below for every row ALTER TABLE leaves NULL.

    try:

        cursor.execute(
            "ALTER TABLE categories ADD COLUMN spending_type TEXT"
        )

        cursor.execute("""
            UPDATE categories SET spending_type = 'Discretionary'
            WHERE type = 'Expense' AND spending_type IS NULL
                AND name IN ('Entertainment', 'Eating_Out')
        """)

        cursor.execute("""
            UPDATE categories SET spending_type = 'Essential'
            WHERE type = 'Expense' AND spending_type IS NULL
        """)

    except sqlite3.OperationalError:

        pass


    # ======================================================
    # onboarding_completed column on users
    # ======================================================
    # Added after the table already existed in some databases,
    # so it's a migration rather than part of CREATE TABLE.

    try:

        cursor.execute("""
            ALTER TABLE users
            ADD COLUMN onboarding_completed INTEGER NOT NULL DEFAULT 0
        """)

    except sqlite3.OperationalError:

        pass


    # ======================================================
    # Login lockout columns on users
    # ======================================================
    # failed_login_attempts resets to 0 on every successful login.
    # locked_until is set once it hits the lockout threshold (see
    # auth.py) and cleared again once the lockout window passes.

    try:

        cursor.execute("""
            ALTER TABLE users
            ADD COLUMN failed_login_attempts INTEGER NOT NULL DEFAULT 0
        """)

    except sqlite3.OperationalError:

        pass

    try:

        cursor.execute("""
            ALTER TABLE users
            ADD COLUMN locked_until TEXT
        """)

    except sqlite3.OperationalError:

        pass


    # ======================================================
    # auth_provider column on users
    # ======================================================
    # 'manual' (password login) or 'google' (Google Sign-In) - a
    # Google account still gets an unusable random password hash
    # (password stays NOT NULL) so nothing has to special-case a
    # missing password column-wide; auth.py/password_reset.py check
    # this column instead to decide what a Google account can and
    # can't do (log in with a password, reset a password that was
    # never really theirs to begin with).

    try:

        cursor.execute("""
            ALTER TABLE users
            ADD COLUMN auth_provider TEXT NOT NULL DEFAULT 'manual'
        """)

    except sqlite3.OperationalError:

        pass


    # ======================================================
    # email_verified column on users
    # ======================================================
    # A manual account starts unverified (0) and can't log in until
    # they click the link sent to their email - see auth.py. Google
    # accounts are marked verified immediately at creation, since
    # Google already confirmed the email address itself.

    try:

        cursor.execute("""
            ALTER TABLE users
            ADD COLUMN email_verified INTEGER NOT NULL DEFAULT 0
        """)

    except sqlite3.OperationalError:

        pass


    # ======================================================
    # Email Verification Tokens Table
    # ======================================================
    # Same shape as password_resets - a separate table rather than
    # reusing that one, since these tokens mean something different
    # (proves the email is real, not "I forgot my password").
    #
    # Named email_verification_tokens (not email_verifications) to
    # read unambiguously as "tokens for verifying an email", distinct
    # from the users.email_verified status itself.

    try:

        cursor.execute("""
            ALTER TABLE email_verifications
            RENAME TO email_verification_tokens
        """)

    except sqlite3.OperationalError:

        pass

    cursor.execute("""
        CREATE TABLE IF NOT EXISTS email_verification_tokens (

            verification_id INTEGER PRIMARY KEY AUTOINCREMENT,

            user_id INTEGER NOT NULL,

            token TEXT UNIQUE NOT NULL,

            expires_at TEXT NOT NULL,

            used INTEGER NOT NULL DEFAULT 0,

            created_at TEXT NOT NULL,

            FOREIGN KEY (user_id)
                REFERENCES users(user_id)
        )
    """)


    # ======================================================
    # User Preferences Table
    # ======================================================

    cursor.execute("""
        CREATE TABLE IF NOT EXISTS user_preferences (

            preference_id INTEGER PRIMARY KEY AUTOINCREMENT,

            user_id INTEGER UNIQUE NOT NULL,

            financial_feeling TEXT,

            habit_difficulty TEXT,

            reminder_enabled INTEGER NOT NULL DEFAULT 0,

            reminder_frequency TEXT NOT NULL DEFAULT 'off',

            reminder_day TEXT,

            reminder_time TEXT,

            FOREIGN KEY (user_id)
                REFERENCES users(user_id)
        )
    """)


    # reminder_frequency / reminder_day added after user_preferences
    # already existed in some databases, so they're migrations too.

    for migration in (
        "ALTER TABLE user_preferences "
        "ADD COLUMN reminder_frequency TEXT NOT NULL DEFAULT 'off'",

        "ALTER TABLE user_preferences "
        "ADD COLUMN reminder_day TEXT"
    ):

        try:

            cursor.execute(migration)

        except sqlite3.OperationalError:

            pass


    # ======================================================
    # Financial Goals Table
    # ======================================================

    cursor.execute("""
        CREATE TABLE IF NOT EXISTS financial_goals (

            goal_id INTEGER PRIMARY KEY AUTOINCREMENT,

            user_id INTEGER NOT NULL,

            goal_type TEXT NOT NULL,

            monthly_savings_target REAL,

            target_amount REAL,

            target_date TEXT,

            status TEXT NOT NULL DEFAULT 'Active',

            FOREIGN KEY (user_id)
                REFERENCES users(user_id)
        )
    """)


    # ======================================================
    # Budgets Table
    # ======================================================

    cursor.execute("""
        CREATE TABLE IF NOT EXISTS budgets (

            budget_id INTEGER PRIMARY KEY AUTOINCREMENT,

            user_id INTEGER NOT NULL,

            month TEXT NOT NULL,

            category TEXT NOT NULL,

            budget_amount REAL NOT NULL,

            UNIQUE (user_id, month, category),

            FOREIGN KEY (user_id)
                REFERENCES users(user_id)
        )
    """)


    # ======================================================
    # Savings Goals Table
    # ======================================================
    # A named, targeted savings goal (e.g. "Japan Trip"), separate
    # from the single onboarding financial_goals/monthly savings
    # target. linked_category optionally ties the goal to one of the
    # user's Expense categories (e.g. "Travel"), so Recommendations
    # can mention the goal when that category shows heavy spending.
    # saved_amount isn't stored here - it's the sum of the goal's
    # rows in savings_goal_contributions (see get_savings_goals()),
    # the same way every other running total in this app is computed
    # from transactions rather than a separately maintained counter.

    cursor.execute("""
        CREATE TABLE IF NOT EXISTS savings_goals (

            goal_id INTEGER PRIMARY KEY AUTOINCREMENT,

            user_id INTEGER NOT NULL,

            name TEXT NOT NULL,

            icon TEXT NOT NULL DEFAULT '🎯',

            target_amount REAL NOT NULL,

            target_date TEXT,

            monthly_contribution REAL DEFAULT 0,

            linked_category TEXT,

            status TEXT NOT NULL DEFAULT 'Active',

            created_at TEXT,

            FOREIGN KEY (user_id)
                REFERENCES users(user_id)
        )
    """)


    # contribution_amount/contribution_frequency added after
    # savings_goals already existed in some databases. The user
    # enters an amount at whatever cadence suits them (Daily/Weekly/
    # Monthly); monthly_contribution stays the monthly-equivalent of
    # that (see recommendation.py's frequency conversion), kept in
    # sync so it can still be read on its own everywhere it already
    # was. Existing rows only ever had a monthly figure, so they
    # backfill as Monthly at that same amount.

    try:

        cursor.execute(
            "ALTER TABLE savings_goals ADD COLUMN contribution_amount REAL"
        )

        cursor.execute(
            "ALTER TABLE savings_goals ADD COLUMN contribution_frequency "
            "TEXT NOT NULL DEFAULT 'Monthly'"
        )

        cursor.execute("""
            UPDATE savings_goals
            SET contribution_amount = monthly_contribution
            WHERE contribution_amount IS NULL
        """)

    except sqlite3.OperationalError:

        pass


    # ======================================================
    # Savings Goal Contributions Table
    # ======================================================
    # One row per time the user adds money to a goal (e.g. RM300
    # today, RM150 next week) - saved_amount for a goal is always
    # SUM(amount) over its rows here, never a manually-edited number.
    # A dedicated table (rather than folding these into expenses)
    # keeps goal contributions clearly separate from actual spending
    # and mirrors the goal_id -> contributions relationship directly.

    cursor.execute("""
        CREATE TABLE IF NOT EXISTS savings_goal_contributions (

            contribution_id INTEGER PRIMARY KEY AUTOINCREMENT,

            goal_id INTEGER NOT NULL,

            user_id INTEGER NOT NULL,

            amount REAL NOT NULL,

            contribution_date TEXT NOT NULL,

            type TEXT NOT NULL DEFAULT 'Manual',

            note TEXT,

            source_expense_id INTEGER,

            created_at TEXT NOT NULL DEFAULT (datetime('now')),

            FOREIGN KEY (goal_id)
                REFERENCES savings_goals(goal_id),

            FOREIGN KEY (user_id)
                REFERENCES users(user_id),

            FOREIGN KEY (source_expense_id)
                REFERENCES expenses(expense_id)
        )
    """)


    # source_expense_id added after savings_goal_contributions already
    # existed in some databases - links a negative-amount 'Withdrawal'
    # row back to the Expense it funded (see add_expense()'s
    # funded_by_goal_id), so deleting/editing that expense can find
    # and reconcile its withdrawal.

    try:

        cursor.execute(
            "ALTER TABLE savings_goal_contributions ADD COLUMN source_expense_id INTEGER"
        )

    except sqlite3.OperationalError:

        pass


    # One-time backfill: earlier versions of this app recorded goal
    # contributions as 'Goal Contribution' (originally 'Transfer')
    # rows in expenses instead of this table. Copy any that still
    # exist across, then remove them from expenses so contributions
    # live in exactly one place going forward.

    cursor.execute("""
        SELECT expense_id, user_id, goal_id, amount, expense_date
        FROM expenses
        WHERE type = 'Goal Contribution' AND goal_id IS NOT NULL
    """)

    legacy_contributions = cursor.fetchall()

    if legacy_contributions:

        cursor.executemany("""
            INSERT INTO savings_goal_contributions (
                goal_id, user_id, amount, contribution_date, type
            )
            VALUES (?, ?, ?, ?, 'Manual')
        """, [
            (row["goal_id"], row["user_id"], row["amount"], row["expense_date"])
            for row in legacy_contributions
        ])

        cursor.execute(
            "DELETE FROM expenses WHERE type = 'Goal Contribution' AND goal_id IS NOT NULL"
        )


    # ======================================================
    # Check-Ins Table
    # ======================================================

    cursor.execute("""
        CREATE TABLE IF NOT EXISTS check_ins (

            check_in_id INTEGER PRIMARY KEY AUTOINCREMENT,

            user_id INTEGER NOT NULL,

            checkin_date TEXT NOT NULL,

            status TEXT NOT NULL DEFAULT 'Completed',

            completed_at TEXT,

            UNIQUE (user_id, checkin_date),

            FOREIGN KEY (user_id)
                REFERENCES users(user_id)
        )
    """)


    # ======================================================
    # Password Resets Table
    # ======================================================

    cursor.execute("""
        CREATE TABLE IF NOT EXISTS password_resets (

            reset_id INTEGER PRIMARY KEY AUTOINCREMENT,

            user_id INTEGER NOT NULL,

            token TEXT UNIQUE NOT NULL,

            expires_at TEXT NOT NULL,

            used INTEGER NOT NULL DEFAULT 0,

            created_at TEXT NOT NULL,

            FOREIGN KEY (user_id)
                REFERENCES users(user_id)
        )
    """)


    # ======================================================
    # Notifications Table
    # ======================================================
    # Persisted events only - a goal reaching its target, say - created
    # once, at the moment the triggering action happens (see
    # _auto_complete_if_reached() -> add_goal_contribution()), not
    # recomputed on every read the way the Dashboard's budget/balance
    # alerts still are. Those two stay purely derived from numbers the
    # Dashboard already has on hand, so they don't need a row here.

    cursor.execute("""
        CREATE TABLE IF NOT EXISTS notifications (

            notification_id INTEGER PRIMARY KEY AUTOINCREMENT,

            user_id INTEGER NOT NULL,

            type TEXT NOT NULL,

            title TEXT,

            message TEXT NOT NULL,

            icon TEXT,

            tone TEXT,

            is_read INTEGER NOT NULL DEFAULT 0,

            created_at TEXT NOT NULL,

            FOREIGN KEY (user_id)
                REFERENCES users(user_id)
        )
    """)


    # ------------------------------------------------------
    # Recurring Monthly Income
    # ------------------------------------------------------
    # One row per user - the amount/day/category currently in
    # effect. Past months are never rewritten when this changes;
    # see ensure_recurring_income_for_month()'s effective_from_month
    # check.

    cursor.execute("""
        CREATE TABLE IF NOT EXISTS recurring_income_settings (

            setting_id INTEGER PRIMARY KEY AUTOINCREMENT,

            user_id INTEGER UNIQUE NOT NULL,

            enabled INTEGER NOT NULL DEFAULT 0,

            amount REAL NOT NULL DEFAULT 0,

            day_of_month INTEGER NOT NULL DEFAULT 1,

            category TEXT,

            effective_from_month TEXT,

            updated_at TEXT NOT NULL DEFAULT (datetime('now')),

            FOREIGN KEY (user_id)
                REFERENCES users(user_id)
        )
    """)


    connection.commit()

    connection.close()


# ==========================================================
# User Account Helpers
# ==========================================================

def create_user(name, email, password_hash, auth_provider="manual", email_verified=False):

    connection = get_connection()

    cursor = connection.cursor()

    cursor.execute("""
        INSERT INTO users (name, email, password, auth_provider, email_verified)
        VALUES (?, ?, ?, ?, ?)
    """, (name, email, password_hash, auth_provider, int(email_verified)))

    user_id = cursor.lastrowid

    connection.commit()

    connection.close()

    return user_id


def get_user_by_email(email):

    connection = get_connection()

    cursor = connection.cursor()

    cursor.execute("""
        SELECT user_id, name, email, password, onboarding_completed,
               failed_login_attempts, locked_until, auth_provider,
               email_verified
        FROM users
        WHERE email = ?
    """, (email,))

    row = cursor.fetchone()

    connection.close()

    return dict(row) if row else None


def get_user_by_id(user_id):

    connection = get_connection()

    cursor = connection.cursor()

    cursor.execute("""
        SELECT user_id, name, email, password, onboarding_completed,
               failed_login_attempts, locked_until, auth_provider,
               email_verified
        FROM users
        WHERE user_id = ?
    """, (user_id,))

    row = cursor.fetchone()

    connection.close()

    return dict(row) if row else None


def user_exists(user_id):
    """
    Used to validate a browser's saved login session on load - the
    frontend keeps the logged-in user in localStorage, which survives
    the account being deleted server-side (e.g. by delete_user.py
    during testing), so without this check a stale session just keeps
    rendering logged-in pages for an account that's gone.
    """

    connection = get_connection()

    cursor = connection.cursor()

    cursor.execute("""
        SELECT 1 FROM users WHERE user_id = ?
    """, (user_id,))

    row = cursor.fetchone()

    connection.close()

    return row is not None


def increment_failed_login_attempts(user_id):
    """
    Increments the user's failed-login counter and returns the new
    count, so the caller (auth.py) can decide whether it just crossed
    the lockout threshold.
    """

    connection = get_connection()

    cursor = connection.cursor()

    cursor.execute("""
        UPDATE users
        SET failed_login_attempts = failed_login_attempts + 1
        WHERE user_id = ?
    """, (user_id,))

    connection.commit()

    cursor.execute("""
        SELECT failed_login_attempts FROM users WHERE user_id = ?
    """, (user_id,))

    attempts = cursor.fetchone()["failed_login_attempts"]

    connection.close()

    return attempts


def lock_account(user_id, locked_until_iso):

    connection = get_connection()

    cursor = connection.cursor()

    cursor.execute("""
        UPDATE users
        SET locked_until = ?
        WHERE user_id = ?
    """, (locked_until_iso, user_id))

    connection.commit()

    connection.close()


def reset_login_attempts(user_id):
    """Called on every successful login, and once a lockout expires."""

    connection = get_connection()

    cursor = connection.cursor()

    cursor.execute("""
        UPDATE users
        SET failed_login_attempts = 0, locked_until = NULL
        WHERE user_id = ?
    """, (user_id,))

    connection.commit()

    connection.close()


def mark_onboarding_completed(user_id):

    connection = get_connection()

    cursor = connection.cursor()

    cursor.execute("""
        UPDATE users
        SET onboarding_completed = 1
        WHERE user_id = ?
    """, (user_id,))

    connection.commit()

    connection.close()


def update_user_password(user_id, password_hash):

    connection = get_connection()

    cursor = connection.cursor()

    cursor.execute("""
        UPDATE users
        SET password = ?
        WHERE user_id = ?
    """, (password_hash, user_id))

    connection.commit()

    connection.close()


# ==========================================================
# Password Resets
# ==========================================================

def create_password_reset(user_id, token, expires_at, created_at):

    connection = get_connection()

    cursor = connection.cursor()

    cursor.execute("""
        INSERT INTO password_resets (user_id, token, expires_at, created_at)
        VALUES (?, ?, ?, ?)
    """, (user_id, token, expires_at, created_at))

    connection.commit()

    connection.close()


def get_valid_password_reset(token, now):

    connection = get_connection()

    cursor = connection.cursor()

    cursor.execute("""
        SELECT * FROM password_resets
        WHERE token = ? AND used = 0 AND expires_at > ?
    """, (token, now))

    row = cursor.fetchone()

    connection.close()

    return dict(row) if row else None


def mark_password_reset_used(token):

    connection = get_connection()

    cursor = connection.cursor()

    cursor.execute("""
        UPDATE password_resets
        SET used = 1
        WHERE token = ?
    """, (token,))

    connection.commit()

    connection.close()


# ==========================================================
# Email Verification
# ==========================================================

def create_email_verification(user_id, token, expires_at, created_at):

    connection = get_connection()

    cursor = connection.cursor()

    cursor.execute("""
        INSERT INTO email_verification_tokens (user_id, token, expires_at, created_at)
        VALUES (?, ?, ?, ?)
    """, (user_id, token, expires_at, created_at))

    connection.commit()

    connection.close()


def get_valid_email_verification(token, now):

    connection = get_connection()

    cursor = connection.cursor()

    cursor.execute("""
        SELECT * FROM email_verification_tokens
        WHERE token = ? AND used = 0 AND expires_at > ?
    """, (token, now))

    row = cursor.fetchone()

    connection.close()

    return dict(row) if row else None


def mark_email_verification_used(token):

    connection = get_connection()

    cursor = connection.cursor()

    cursor.execute("""
        UPDATE email_verification_tokens
        SET used = 1
        WHERE token = ?
    """, (token,))

    connection.commit()

    connection.close()


def get_last_verification_sent_at(user_id):
    """
    Most recent created_at among this user's verification tokens
    (sent or resent), or None if they've never had one. Used to
    enforce a cooldown between /resend-verification calls server-side
    - the frontend's own countdown is just a convenience, not the
    actual limit.
    """

    connection = get_connection()

    cursor = connection.cursor()

    cursor.execute("""
        SELECT created_at FROM email_verification_tokens
        WHERE user_id = ?
        ORDER BY created_at DESC
        LIMIT 1
    """, (user_id,))

    row = cursor.fetchone()

    connection.close()

    return row["created_at"] if row else None


def mark_email_verified(user_id):

    connection = get_connection()

    cursor = connection.cursor()

    cursor.execute("""
        UPDATE users
        SET email_verified = 1
        WHERE user_id = ?
    """, (user_id,))

    connection.commit()

    connection.close()


def is_email_verified(user_id):
    """
    Used by financial-data write endpoints (expenses, budgets, savings
    goals, onboarding, predictions) to refuse saving anything for an
    account that hasn't verified its email yet - checked again at the
    API layer since this app trusts whatever user_id a request sends
    rather than a real server session, so the frontend's own block
    (an unverified account never gets a logged-in session at all)
    isn't the only thing standing in the way.
    """

    connection = get_connection()

    cursor = connection.cursor()

    cursor.execute("""
        SELECT email_verified FROM users WHERE user_id = ?
    """, (user_id,))

    row = cursor.fetchone()

    connection.close()

    return bool(row and row["email_verified"])


# ==========================================================
# Save Prediction Results
# ==========================================================

def save_prediction(
    financial_data,
    spending_behaviour,
    probabilities,
    shap_values,
    recommendations,
    user_id=None,
    month=None
):
    """
    Always inserts a fresh financial_data/predictions row - every
    "Analyse My Spending" run is kept, re-analysing a month you've
    already analysed included, rather than destroying what was there
    before. Nothing here decides which run is "the" analysis for a
    month; every reader that needs just one (the Dashboard, AI
    Analysis's month picker, the exported report) picks the most
    recent row for that month itself - see
    get_latest_assessment()/get_prediction_id_for_month(). Financial
    History's main list is the one exception - it shows every run,
    not just the latest; see get_assessment_history().
    """

    connection = get_connection()

    cursor = connection.cursor()

    created_at = datetime.now().isoformat()


    # ======================================================
    # Save Financial Data
    # ======================================================

    cursor.execute("""
        INSERT INTO financial_data (
            user_id,
            Income,
            Desired_Savings,
            Rent,
            Groceries,
            Transport,
            Utilities,
            Entertainment,
            Eating_Out,
            Miscellaneous,
            Healthcare,
            Education,
            Insurance,
            Loan_Repayment,
            month
        )

        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    """, (
        user_id,
        financial_data["Income"],
        financial_data["Desired_Savings"],
        financial_data["Rent"],
        financial_data["Groceries"],
        financial_data["Transport"],
        financial_data["Utilities"],
        financial_data["Entertainment"],
        financial_data["Eating_Out"],
        financial_data.get("Miscellaneous", 0),
        financial_data.get("Healthcare", 0),
        financial_data.get("Education", 0),
        financial_data.get("Insurance", 0),
        financial_data.get("Loan_Repayment", 0),
        month
    ))

    financial_id = cursor.lastrowid


    # ======================================================
    # Save Prediction
    # ======================================================

    cursor.execute("""
        INSERT INTO predictions (
            user_id,
            financial_id,
            spending_behaviour,
            Healthy_probability,
            Moderate_probability,
            Unhealthy_probability,
            created_at
        )

        VALUES (?, ?, ?, ?, ?, ?, ?)
    """, (
        user_id,
        financial_id,
        spending_behaviour,
        probabilities["Healthy"],
        probabilities["Moderate"],
        probabilities["Unhealthy"],
        created_at
    ))

    prediction_id = cursor.lastrowid


    # ======================================================
    # Save Actual SHAP Values
    # ======================================================

    cursor.execute("""
        INSERT INTO shap_explanations (
            prediction_id,
            Savings_Rate,
            Expense_Ratio,
            Essential_Spending_Ratio
        )

        VALUES (?, ?, ?, ?)
    """, (
        prediction_id,
        shap_values["Savings_Rate"],
        shap_values["Expense_Ratio"],
        shap_values["Essential_Spending_Ratio"]
    ))


    # ======================================================
    # Save Recommendations
    # ======================================================

    for recommendation in recommendations:

        cursor.execute("""
            INSERT INTO recommendations (
                prediction_id,
                recommendation
            )

            VALUES (?, ?)
        """, (
            prediction_id,
            recommendation
        ))


    connection.commit()

    connection.close()


    return {
        "financial_id": financial_id,
        "prediction_id": prediction_id,
        "created_at": created_at
    }


# ==========================================================
# Latest AI Assessment For A User
# ==========================================================
# Used by the Dashboard: the most recent financial_data +
# prediction submitted through AI Spending Analysis.

def get_latest_assessment(user_id, month):
    """
    The most recent AI Spending Analysis actually run for `month` -
    not just the most recent analysis ever run, which would show a
    different month's result (e.g. a stale "Unhealthy" from a month
    the user previously analysed) while viewing an unrelated month on
    the Dashboard. Returns None when nothing was analysed for this
    month, so the Dashboard can show its empty state instead.
    """

    connection = get_connection()

    cursor = connection.cursor()

    cursor.execute("""
        SELECT
            f.Income,
            f.Desired_Savings,
            p.spending_behaviour,
            p.Healthy_probability,
            p.Moderate_probability,
            p.Unhealthy_probability,
            s.Savings_Rate AS shap_Savings_Rate,
            s.Expense_Ratio AS shap_Expense_Ratio,
            s.Essential_Spending_Ratio AS shap_Essential_Spending_Ratio
        FROM predictions p
        JOIN financial_data f ON f.financial_id = p.financial_id
        LEFT JOIN shap_explanations s ON s.prediction_id = p.prediction_id
        WHERE p.user_id = ? AND f.month = ?
        ORDER BY p.prediction_id DESC
        LIMIT 1
    """, (user_id, month))

    row = cursor.fetchone()

    connection.close()

    return dict(row) if row else None


def get_prediction_id_for_month(user_id, month):
    """
    The prediction_id of the AI Spending Analysis saved for `month`,
    or None if that month has never been analysed. Since
    save_prediction() keeps one record per (user_id, month) going
    forward, there's at most one match - ORDER BY/LIMIT here is only
    a safety net for any pre-migration leftovers.
    """

    connection = get_connection()

    cursor = connection.cursor()

    cursor.execute("""
        SELECT p.prediction_id
        FROM predictions p
        JOIN financial_data f ON f.financial_id = p.financial_id
        WHERE p.user_id = ? AND f.month = ?
        ORDER BY p.prediction_id DESC
        LIMIT 1
    """, (user_id, month))

    row = cursor.fetchone()

    connection.close()

    return row["prediction_id"] if row else None


def get_assessment_history(user_id, month=None):
    """
    Every analysis run the user has ever made - this is Financial
    History's main list and what the exported report/CSV draw from.
    A month re-analysed several times shows one row per run, not just
    the latest; is_latest_for_month flags which row is the current
    one for its month (always 0 for a hypothetical run, month IS
    NULL, since there's nothing to pick "the" one of among those).
    """

    connection = get_connection()

    cursor = connection.cursor()

    query = """
        SELECT
            p.prediction_id,
            p.created_at,
            f.Income,
            f.Desired_Savings,
            f.month AS analysed_month,
            p.spending_behaviour,
            p.Healthy_probability,
            p.Moderate_probability,
            p.Unhealthy_probability,
            CASE
                WHEN f.month IS NULL THEN 0
                WHEN p.prediction_id = (
                    SELECT MAX(p2.prediction_id)
                    FROM predictions p2
                    JOIN financial_data f2 ON f2.financial_id = p2.financial_id
                    WHERE p2.user_id = p.user_id AND f2.month = f.month
                ) THEN 1
                ELSE 0
            END AS is_latest_for_month
        FROM predictions p
        JOIN financial_data f ON f.financial_id = p.financial_id
        WHERE p.user_id = ?
    """
    params = [user_id]

    if month:
        query += " AND substr(p.created_at, 1, 7) = ?"
        params.append(month)

    query += " ORDER BY p.prediction_id ASC"

    cursor.execute(query, params)

    rows = cursor.fetchall()

    connection.close()

    return [dict(row) for row in rows]


# ==========================================================
# Full Detail For One Past Assessment
# ==========================================================
# Everything needed to rebuild the Recommendations view for a
# specific past prediction - the raw financial_data and SHAP
# values recorded at the time, plus the recommendation sentences
# generated then. The spending plan and explanation text are not
# stored; the caller recomputes them from this data with the same
# deterministic functions used for a live analysis.

def get_assessment_detail(user_id, prediction_id):

    connection = get_connection()

    cursor = connection.cursor()

    cursor.execute("""
        SELECT
            p.prediction_id,
            p.created_at,
            p.spending_behaviour,
            p.Healthy_probability,
            p.Moderate_probability,
            p.Unhealthy_probability,
            f.Income,
            f.Desired_Savings,
            f.Rent,
            f.Groceries,
            f.Transport,
            f.Utilities,
            f.Entertainment,
            f.Eating_Out,
            f.Miscellaneous,
            f.Healthcare,
            f.Education,
            f.Insurance,
            f.Loan_Repayment,
            f.month AS analysed_month,
            s.Savings_Rate AS shap_Savings_Rate,
            s.Expense_Ratio AS shap_Expense_Ratio,
            s.Essential_Spending_Ratio AS shap_Essential_Spending_Ratio
        FROM predictions p
        JOIN financial_data f ON f.financial_id = p.financial_id
        LEFT JOIN shap_explanations s ON s.prediction_id = p.prediction_id
        WHERE p.prediction_id = ? AND p.user_id = ?
    """, (prediction_id, user_id))

    row = cursor.fetchone()

    if not row:
        connection.close()
        return None

    cursor.execute("""
        SELECT recommendation FROM recommendations
        WHERE prediction_id = ?
        ORDER BY recommendation_id ASC
    """, (prediction_id,))

    recommendation_rows = cursor.fetchall()

    connection.close()

    detail = dict(row)

    detail["recommendations"] = [
        record["recommendation"] for record in recommendation_rows
    ]

    return detail


# ==========================================================
# Expenses
# ==========================================================

def get_expense_by_id(expense_id, user_id):

    connection = get_connection()

    cursor = connection.cursor()

    cursor.execute("""
        SELECT * FROM expenses
        WHERE expense_id = ? AND user_id = ?
    """, (expense_id, user_id))

    row = cursor.fetchone()

    connection.close()

    return dict(row) if row else None


def add_expense(
    user_id, expense_date, category, description, amount,
    expense_type="Expense", funded_by_goal_id=None, funded_amount=None,
    spending_type=None
):

    connection = get_connection()

    cursor = connection.cursor()

    cursor.execute("""
        INSERT INTO expenses (
            user_id, expense_date, category, description, amount, type,
            funded_by_goal_id, funded_amount, spending_type
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    """, (
        user_id, expense_date, category, description, amount, expense_type,
        funded_by_goal_id, funded_amount, spending_type
    ))

    expense_id = cursor.lastrowid

    if funded_by_goal_id and funded_amount:

        # A negative-amount 'Withdrawal' row - nets against ordinary
        # contributions in the same monthly total, so the Dashboard's
        # Available Balance doesn't subtract this money twice (once
        # when it was saved, again now that it's actually spent).
        # funded_amount may be less than amount (a split payment,
        # when the goal didn't have enough saved to cover it all) -
        # only the covered portion is withdrawn from the goal.
        cursor.execute("""
            INSERT INTO savings_goal_contributions (
                goal_id, user_id, amount, contribution_date, type,
                source_expense_id
            )
            VALUES (?, ?, ?, ?, 'Withdrawal', ?)
        """, (funded_by_goal_id, user_id, -funded_amount, expense_date, expense_id))

    connection.commit()

    connection.close()

    return expense_id


def list_expenses(
    user_id, month=None, category=None, expense_type="Expense",
    spending_type=None
):

    connection = get_connection()

    cursor = connection.cursor()

    query = "SELECT * FROM expenses WHERE user_id = ? AND type = ?"
    params = [user_id, expense_type]

    if month:
        query += " AND substr(expense_date, 1, 7) = ?"
        params.append(month)

    if category:
        query += " AND category = ?"
        params.append(category)

    if spending_type:
        query += " AND spending_type = ?"
        params.append(spending_type)

    query += " ORDER BY expense_date DESC, expense_id DESC"

    cursor.execute(query, params)

    rows = cursor.fetchall()

    connection.close()

    return [dict(row) for row in rows]


def update_expense(
    expense_id, user_id, expense_date, category, description, amount,
    expense_type="Expense", funded_by_goal_id=None, funded_amount=None,
    spending_type=None
):

    connection = get_connection()

    cursor = connection.cursor()

    cursor.execute("""
        UPDATE expenses
        SET expense_date = ?, category = ?, description = ?, amount = ?,
            type = ?, funded_by_goal_id = ?, funded_amount = ?,
            spending_type = ?
        WHERE expense_id = ? AND user_id = ?
    """, (
        expense_date, category, description, amount, expense_type,
        funded_by_goal_id, funded_amount, spending_type, expense_id, user_id
    ))

    updated = cursor.rowcount > 0

    if updated:

        # Reconcile the linked withdrawal from scratch rather than
        # trying to patch it in place - simplest way to stay correct
        # whether the amount, date or funding goal changed (or the
        # expense is no longer funded from savings at all).
        cursor.execute(
            "DELETE FROM savings_goal_contributions WHERE source_expense_id = ? AND user_id = ?",
            (expense_id, user_id)
        )

        if funded_by_goal_id and funded_amount:

            cursor.execute("""
                INSERT INTO savings_goal_contributions (
                    goal_id, user_id, amount, contribution_date, type,
                    source_expense_id
                )
                VALUES (?, ?, ?, ?, 'Withdrawal', ?)
            """, (funded_by_goal_id, user_id, -funded_amount, expense_date, expense_id))

    connection.commit()

    connection.close()

    return updated


def delete_expense(expense_id, user_id):

    connection = get_connection()

    cursor = connection.cursor()

    # Deleting the expense also reverses any withdrawal it caused,
    # restoring that amount to the goal's saved_amount.
    cursor.execute(
        "DELETE FROM savings_goal_contributions WHERE source_expense_id = ? AND user_id = ?",
        (expense_id, user_id)
    )

    cursor.execute("""
        DELETE FROM expenses
        WHERE expense_id = ? AND user_id = ?
    """, (expense_id, user_id))

    deleted = cursor.rowcount > 0

    connection.commit()

    connection.close()

    return deleted


# ==========================================================
# Categories
# ==========================================================
# Six built-in Expense categories carry an ml_mapping - they line
# up one-to-one with the ML model's Feature Set C. Every other
# category (built-in extras like Healthcare/Education, or anything
# a user creates themselves) has ml_mapping = NULL and folds into
# "Miscellaneous" when a spending analysis aggregates transactions -
# see get_expense_totals_for_ml(). Income categories don't need a
# mapping at all; every Income transaction just adds to the total.

DEFAULT_EXPENSE_CATEGORIES = [
    ("Rent", "🏠", "Rent", "Essential"),
    ("Groceries", "🛒", "Groceries", "Essential"),
    ("Transport", "🚗", "Transport", "Essential"),
    ("Utilities", "💡", "Utilities", "Essential"),
    ("Entertainment", "🎮", "Entertainment", "Discretionary"),
    ("Eating_Out", "🍜", "Eating_Out", "Discretionary"),
    ("Healthcare", "🏥", None, "Essential"),
    ("Education", "🎓", None, "Essential"),
    ("Insurance", "🛡️", None, "Essential"),
    ("Loan_Repayment", "🏦", None, "Essential"),
    ("Transfer", "💸", None, "Essential"),
    ("Others", "📦", None, "Essential")
]

DEFAULT_INCOME_CATEGORIES = [
    ("Salary", "💼"),
    ("Business / Self-Employment", "💰"),
    ("Extra Income", "💵"),
    ("Gifts", "🎁"),
    ("Insurance Payout", "🛡️"),
    ("Parental Leave", "👶"),
    ("Other", "📦")
]

ML_CATEGORY_KEYS = (
    "Rent", "Groceries", "Transport",
    "Utilities", "Entertainment", "Eating_Out"
)


def seed_default_categories(user_id):

    connection = get_connection()

    cursor = connection.cursor()

    # 'Business' was renamed to 'Business / Self-Employment' for
    # clarity - migrate an existing default category (and any
    # transactions already filed under the old name, since category
    # is stored as plain text, not a foreign key) before the INSERT
    # OR IGNORE below, so a user who already had it doesn't end up
    # with both the old and new name as separate categories.
    cursor.execute("""
        UPDATE categories SET name = 'Business / Self-Employment', icon = '💰'
        WHERE user_id = ? AND type = 'Income' AND name = 'Business' AND is_default = 1
    """, (user_id,))

    cursor.execute("""
        UPDATE expenses SET category = 'Business / Self-Employment'
        WHERE user_id = ? AND type = 'Income' AND category = 'Business'
    """, (user_id,))

    for name, icon, ml_mapping, spending_type in DEFAULT_EXPENSE_CATEGORIES:

        cursor.execute("""
            INSERT OR IGNORE INTO categories (
                user_id, type, name, icon, ml_mapping, is_default, spending_type
            )
            VALUES (?, 'Expense', ?, ?, ?, 1, ?)
        """, (user_id, name, icon, ml_mapping, spending_type))

    for name, icon in DEFAULT_INCOME_CATEGORIES:

        cursor.execute("""
            INSERT OR IGNORE INTO categories (
                user_id, type, name, icon, ml_mapping, is_default
            )
            VALUES (?, 'Income', ?, ?, NULL, 1)
        """, (user_id, name, icon))

    # 'Loan' used to be a default Income category, but a loan is cash
    # in hand, not earnings - counting it as income would inflate
    # Savings_Rate/Expense_Ratio and skew the spending-behaviour
    # analysis. Drop it now that it's no longer seeded, but only when
    # nothing actually used it - an existing Loan transaction's
    # category should never silently disappear out from under it.
    cursor.execute("""
        DELETE FROM categories
        WHERE user_id = ? AND type = 'Income' AND name = 'Loan' AND is_default = 1
            AND NOT EXISTS (
                SELECT 1 FROM expenses
                WHERE expenses.user_id = categories.user_id
                    AND expenses.type = 'Income' AND expenses.category = 'Loan'
            )
    """, (user_id,))

    connection.commit()

    connection.close()


def get_categories(user_id, category_type):

    # Always re-seed rather than only when a user has zero categories -
    # INSERT OR IGNORE against the (user_id, type, name) UNIQUE
    # constraint makes this a cheap no-op for defaults the user
    # already has, but it means an existing account also picks up any
    # new default category (e.g. 'Transfer') added to
    # DEFAULT_EXPENSE_CATEGORIES later, not just brand new signups.
    seed_default_categories(user_id)

    connection = get_connection()

    cursor = connection.cursor()

    cursor.execute("""
        SELECT * FROM categories
        WHERE user_id = ? AND type = ?
        ORDER BY is_default DESC, category_id ASC
    """, (user_id, category_type))

    rows = cursor.fetchall()

    connection.close()

    return [dict(row) for row in rows]


def find_category(user_id, category_type, name):
    """
    Looks up one category by name - expenses store category as plain
    text rather than a foreign key, so this is how the route layer
    resolves a category's spending_type (and validates the category
    actually exists) when an expense names it.
    """

    for category in get_categories(user_id, category_type):
        if category["name"] == name:
            return category

    return None


def create_category(user_id, category_type, name, icon, spending_type=None):

    connection = get_connection()

    cursor = connection.cursor()

    cursor.execute("""
        INSERT INTO categories (user_id, type, name, icon, ml_mapping, is_default, spending_type)
        VALUES (?, ?, ?, ?, NULL, 0, ?)
    """, (user_id, category_type, name, icon, spending_type))

    category_id = cursor.lastrowid

    connection.commit()

    connection.close()

    return category_id


def get_category_by_id(category_id, user_id):

    connection = get_connection()

    cursor = connection.cursor()

    cursor.execute("""
        SELECT * FROM categories WHERE category_id = ? AND user_id = ?
    """, (category_id, user_id))

    row = cursor.fetchone()

    connection.close()

    return dict(row) if row else None


# Changing a category's spending_type also backfills every expense
# already filed under it, so Essential/Discretionary filters, badges
# and the "Spending Paid from Savings" split always reflect the
# category's CURRENT classification rather than whatever it happened
# to be when each expense was recorded - the category is the single
# source of truth, not a value snapshotted per transaction.
def update_category(category_id, user_id, spending_type):

    connection = get_connection()

    cursor = connection.cursor()

    cursor.execute("""
        UPDATE categories SET spending_type = ?
        WHERE category_id = ? AND user_id = ? AND type = 'Expense'
    """, (spending_type, category_id, user_id))

    updated = cursor.rowcount > 0

    if updated:

        cursor.execute("""
            UPDATE expenses SET spending_type = ?
            WHERE user_id = ? AND type = 'Expense'
                AND category = (
                    SELECT name FROM categories WHERE category_id = ? AND user_id = ?
                )
        """, (spending_type, user_id, category_id, user_id))

    connection.commit()

    connection.close()

    return updated


# ==========================================================
# Transaction Aggregation For ML Spending Analysis
# ==========================================================

def previous_month_str(month_str):

    year, month_num = (int(part) for part in month_str.split("-"))

    month_num -= 1

    if month_num == 0:
        month_num = 12
        year -= 1

    return f"{year:04d}-{month_num:02d}"


def next_month_str(month_str):

    year, month_num = (int(part) for part in month_str.split("-"))

    month_num += 1

    if month_num == 13:
        month_num = 1
        year += 1

    return f"{year:04d}-{month_num:02d}"


def get_monthly_totals(user_id, month):
    """
    Income, expense and savings totals for one month, plus how many
    transactions made up each - used by the Dashboard to compute
    month-over-month trend percentages on its stat cards. Expense
    total here is the full raw spending amount (same definition as
    get_monthly_trends()'s total_expenses), not split by funding
    source.
    """

    connection = get_connection()

    cursor = connection.cursor()

    cursor.execute("""
        SELECT COALESCE(SUM(amount), 0) AS total, COUNT(*) AS count
        FROM expenses
        WHERE user_id = ? AND type = 'Income' AND substr(expense_date, 1, 7) = ?
    """, (user_id, month))

    income_row = cursor.fetchone()

    cursor.execute("""
        SELECT COALESCE(SUM(amount), 0) AS total, COUNT(*) AS count
        FROM expenses
        WHERE user_id = ? AND type = 'Expense' AND substr(expense_date, 1, 7) = ?
    """, (user_id, month))

    expense_row = cursor.fetchone()

    cursor.execute("""
        SELECT COALESCE(SUM(amount), 0) AS total, COUNT(*) AS count
        FROM savings_goal_contributions
        WHERE user_id = ? AND substr(contribution_date, 1, 7) = ? AND amount > 0
    """, (user_id, month))

    saved_row = cursor.fetchone()

    connection.close()

    return {
        "income": income_row["total"],
        "income_count": income_row["count"],
        "total_expenses": expense_row["total"],
        "expense_count": expense_row["count"],
        "saved_to_goals": saved_row["total"],
        "saved_count": saved_row["count"]
    }


def get_income_total(user_id, month):

    connection = get_connection()

    cursor = connection.cursor()

    cursor.execute("""
        SELECT COALESCE(SUM(amount), 0) AS total
        FROM expenses
        WHERE user_id = ? AND type = 'Income'
            AND substr(expense_date, 1, 7) = ?
    """, (user_id, month))

    total = cursor.fetchone()["total"]

    connection.close()

    return total


def get_goal_contributions_total(user_id, month):
    """
    NET money moved into savings goals for the month (contributions
    minus withdrawals) - used by the Dashboard's Available Balance
    formula, since a withdrawal this month needs to net against the
    expense it funded so that money isn't subtracted twice. Kept
    separate from total_expenses so it never touches Expense Ratio.

    Not meant for display as-is - a withdrawal-heavy month could make
    this negative, which reads as "you lost savings" rather than what
    it actually means for the balance formula. See
    get_goal_contributions_saved_total() for the "Saved to Goals"
    stat shown on the Dashboard.
    """

    connection = get_connection()

    cursor = connection.cursor()

    cursor.execute("""
        SELECT COALESCE(SUM(amount), 0) AS total
        FROM savings_goal_contributions
        WHERE user_id = ? AND substr(contribution_date, 1, 7) = ?
    """, (user_id, month))

    total = cursor.fetchone()["total"]

    connection.close()

    return total


def get_opening_balance(user_id, month):
    """
    The Dashboard's "Available Balance" carried in from every prior
    month - cumulative (income - total_expenses - goal_net) for every
    month strictly before `month`, back to this user's first-ever
    expenses row. A user with no expenses rows at all has no history
    to carry forward, so this returns 0 without looping.

    Uses the exact same three figures and formula as dashboard.py's
    `remaining` (income, the FULL raw total_expenses, and NET goal
    contributions - see get_goal_contributions_total()'s docstring for
    why the raw total and the net figure don't double-count a
    savings-funded expense), just summed across months instead of for
    one. Never touches Income on its own - nothing here is read by
    preprocessing.compute_financial_profile() or the AI pipeline,
    which both still call get_income_total() directly for a single
    month, so Expense Ratio/Savings Rate are unaffected by this.
    """

    connection = get_connection()

    cursor = connection.cursor()

    cursor.execute("""
        SELECT MIN(substr(expense_date, 1, 7)) AS start_month
        FROM expenses
        WHERE user_id = ?
    """, (user_id,))

    start_month = cursor.fetchone()["start_month"]

    connection.close()

    if not start_month or start_month >= month:
        return 0.0

    balance = 0.0
    walk_month = start_month

    while walk_month < month:

        totals = get_monthly_totals(user_id, walk_month)
        goal_net = get_goal_contributions_total(user_id, walk_month)

        balance += totals["income"] - totals["total_expenses"] - goal_net

        walk_month = next_month_str(walk_month)

    return balance


def get_goal_contributions_saved_total(user_id, month):
    """
    How much the user actually put INTO savings goals this month -
    unlike get_goal_contributions_total(), withdrawals (money spent
    from a goal) aren't netted against this, so a month where more
    was spent from goals than saved into them still shows what was
    genuinely saved, not a negative number. This is what the
    Dashboard's 'Saved to Goals' stat displays.
    """

    connection = get_connection()

    cursor = connection.cursor()

    cursor.execute("""
        SELECT COALESCE(SUM(amount), 0) AS total
        FROM savings_goal_contributions
        WHERE user_id = ? AND substr(contribution_date, 1, 7) = ? AND amount > 0
    """, (user_id, month))

    total = cursor.fetchone()["total"]

    connection.close()

    return total


def get_monthly_trends(user_id, months=6):
    """
    Income, total expenses and amount saved to goals for each of the
    last `months` calendar months (oldest first, ending with the
    current month) - the data behind Financial History's trend
    charts and Monthly Summary table. total_expenses here is the
    full raw spending total (same definition as the Dashboard's
    category_totals/total_expenses), not split by funding source,
    since a trend view is about real money going out each month.

    category_totals aggregates every expense across the whole range
    into one breakdown, for a single "Spending by Category" chart
    covering the period rather than one per month.
    """

    connection = get_connection()

    cursor = connection.cursor()

    today = date.today()

    month_list = []
    year, month_num = today.year, today.month

    for _ in range(months):

        month_list.append(f"{year:04d}-{month_num:02d}")

        month_num -= 1

        if month_num == 0:
            month_num = 12
            year -= 1

    month_list.reverse()

    monthly_summary = []
    category_totals = {}

    for month in month_list:

        cursor.execute("""
            SELECT COALESCE(SUM(amount), 0) AS total, COUNT(*) AS count
            FROM expenses
            WHERE user_id = ? AND type = 'Income' AND substr(expense_date, 1, 7) = ?
        """, (user_id, month))

        income_row = cursor.fetchone()
        income = income_row["total"]
        income_count = income_row["count"]

        cursor.execute("""
            SELECT category, amount, funded_by_goal_id, funded_amount
            FROM expenses
            WHERE user_id = ? AND type = 'Expense' AND substr(expense_date, 1, 7) = ?
        """, (user_id, month))

        expense_rows = cursor.fetchall()

        # Income-funded only, matching the Dashboard's Current-Month
        # Expenses card and income_funded_category_totals - an expense
        # paid from money already saved in a goal isn't this month's
        # income going out, even though it's still real spending
        # (still counted in Expense History). expense_count stays the
        # full transaction count regardless of funding source, same
        # as the Dashboard's transaction_counts.expenses.
        total_expenses = 0
        expense_count = len(expense_rows)

        for row in expense_rows:

            income_funded_amount, _ = split_expense_by_funding_source(row)

            total_expenses += income_funded_amount

            if income_funded_amount > 0:
                category_totals[row["category"]] = (
                    category_totals.get(row["category"], 0) + income_funded_amount
                )

        cursor.execute("""
            SELECT COALESCE(SUM(amount), 0) AS total
            FROM savings_goal_contributions
            WHERE user_id = ? AND substr(contribution_date, 1, 7) = ? AND amount > 0
        """, (user_id, month))

        saved_to_goals = cursor.fetchone()["total"]

        monthly_summary.append({
            "month": month,
            "income": income,
            "income_count": income_count,
            "total_expenses": total_expenses,
            "expense_count": expense_count,
            "saved_to_goals": saved_to_goals,
            "net": income - total_expenses
        })

    connection.close()

    return {
        "monthly_summary": monthly_summary,
        "category_totals": category_totals
    }


def split_expense_by_funding_source(expense):
    """
    Splits one expense row into (income_funded_amount,
    savings_funded_amount) - how much of it was paid from this
    month's income vs money already saved in a goal. Shared by
    Budget vs Actual (budgets.py), the Dashboard's Current-Month
    Expenses / Paid from Savings split (dashboard.py), and the ML
    model's Expense Ratio features below - all three need to agree
    on what "this month's spending" means, since a savings-funded
    expense is real spending (still counted in Expense History /
    Spending Overview's full total) but isn't money coming out of
    this month's income.
    """

    amount = expense["amount"]

    if expense["funded_by_goal_id"]:
        funded_amount = expense["funded_amount"] if expense["funded_amount"] is not None else amount
        savings_funded = min(funded_amount, amount)
        income_funded = max(amount - funded_amount, 0)
    else:
        income_funded = amount
        savings_funded = 0

    return income_funded, savings_funded


def get_expense_totals_for_ml(user_id, month):
    """
    Category totals for the ML model's Expense Ratio and related
    features - these describe how much of THIS MONTH's INCOME went
    to spending, so an expense (fully or partly) paid from money
    already saved in a goal is excluded to that extent: that money
    isn't current income being spent, even though it still counts
    as real spending in Spending Overview (see list_expenses()).
    Only the portion actually left over to pay from income - amount
    minus funded_amount - counts here.
    """

    connection = get_connection()

    cursor = connection.cursor()

    cursor.execute("""
        SELECT e.category, e.amount, e.funded_by_goal_id, e.funded_amount,
            c.ml_mapping
        FROM expenses e
        LEFT JOIN categories c
            ON c.user_id = e.user_id
            AND c.type = 'Expense'
            AND c.name = e.category
        WHERE e.user_id = ? AND e.type = 'Expense'
            AND substr(e.expense_date, 1, 7) = ?
    """, (user_id, month))

    rows = cursor.fetchall()

    connection.close()

    totals = {key: 0 for key in ML_CATEGORY_KEYS}
    totals["Miscellaneous"] = 0

    for row in rows:

        mapping = row["ml_mapping"] if row["ml_mapping"] in ML_CATEGORY_KEYS else "Miscellaneous"

        income_funded_amount, _ = split_expense_by_funding_source(row)

        totals[mapping] += income_funded_amount

    return totals


def get_miscellaneous_breakdown_for_ml(user_id, month):
    """
    Per-category breakdown of everything that falls into the
    "Miscellaneous" bucket in get_expense_totals_for_ml() - built-in
    extras like Healthcare/Education plus any custom category a user
    created. Lets the frontend show each category individually
    instead of only the combined Miscellaneous total.
    """

    connection = get_connection()

    cursor = connection.cursor()

    cursor.execute("""
        SELECT e.category, e.amount, e.funded_by_goal_id, e.funded_amount,
            c.ml_mapping
        FROM expenses e
        LEFT JOIN categories c
            ON c.user_id = e.user_id
            AND c.type = 'Expense'
            AND c.name = e.category
        WHERE e.user_id = ? AND e.type = 'Expense'
            AND substr(e.expense_date, 1, 7) = ?
    """, (user_id, month))

    rows = cursor.fetchall()

    connection.close()

    totals_by_category = {}

    for row in rows:

        if row["ml_mapping"] in ML_CATEGORY_KEYS:
            continue

        income_funded_amount, _ = split_expense_by_funding_source(row)

        totals_by_category[row["category"]] = (
            totals_by_category.get(row["category"], 0) + income_funded_amount
        )

    return [
        {"category": category, "amount": amount}
        for category, amount in sorted(
            totals_by_category.items(),
            key=lambda item: item[1],
            reverse=True
        )
    ]


def get_savings_funded_totals_by_category(user_id, month):
    """
    Per-category totals of the SAVINGS-funded portion of this
    month's spending - the mirror of get_miscellaneous_breakdown_for_ml()'s
    income-funded totals, but covering every category (not just the
    ones without their own ML feature), since any category can in
    principle be paid partly or fully from a savings goal. Only
    categories with a real (>0) savings-funded amount are included,
    so the frontend never has to filter out a zero-amount entry
    itself before showing "why doesn't this category's income-
    funded figure match what I actually spent". Also broken down by
    which goal(s) funded it, so the frontend can name the goal (e.g.
    "paid from China Trip savings") instead of speaking generically.
    """

    connection = get_connection()

    cursor = connection.cursor()

    cursor.execute("""
        SELECT e.category, e.amount, e.funded_by_goal_id, e.funded_amount,
            g.name AS goal_name
        FROM expenses e
        LEFT JOIN savings_goals g ON g.goal_id = e.funded_by_goal_id
        WHERE e.user_id = ? AND e.type = 'Expense'
            AND substr(e.expense_date, 1, 7) = ?
    """, (user_id, month))

    rows = cursor.fetchall()

    connection.close()

    totals_by_category = {}
    goals_by_category = {}

    for row in rows:

        _, savings_funded_amount = split_expense_by_funding_source(row)

        if savings_funded_amount <= 0:
            continue

        category = row["category"]

        totals_by_category[category] = (
            totals_by_category.get(category, 0) + savings_funded_amount
        )

        goal_totals = goals_by_category.setdefault(category, {})
        goal_key = (row["funded_by_goal_id"], row["goal_name"] or "a savings goal")
        goal_totals[goal_key] = goal_totals.get(goal_key, 0) + savings_funded_amount

    return [
        {
            "category": category,
            "amount": amount,
            "goals": [
                {"goal_id": goal_id, "name": name, "amount": goal_amount}
                for (goal_id, name), goal_amount in sorted(
                    goals_by_category[category].items(),
                    key=lambda item: item[1],
                    reverse=True
                )
            ]
        }
        for category, amount in sorted(
            totals_by_category.items(),
            key=lambda item: item[1],
            reverse=True
        )
    ]


# ==========================================================
# Savings Goals (named goals like "Japan Trip", distinct from
# the single onboarding monthly savings target below)
# ==========================================================

def create_savings_goal(
    user_id, name, icon, target_amount, target_date,
    contribution_amount, contribution_frequency, monthly_contribution,
    linked_category
):

    connection = get_connection()

    cursor = connection.cursor()

    cursor.execute("""
        INSERT INTO savings_goals (
            user_id, name, icon, target_amount, target_date,
            contribution_amount, contribution_frequency, monthly_contribution,
            linked_category, status, created_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Active', ?)
    """, (
        user_id, name, icon, target_amount, target_date,
        contribution_amount, contribution_frequency, monthly_contribution,
        linked_category, datetime.now().isoformat()
    ))

    goal_id = cursor.lastrowid

    connection.commit()

    connection.close()

    return goal_id


def _period_start(frequency):
    """
    Start date (as an ISO string) of the current Daily/Weekly/Monthly
    period a goal's contribution_frequency is planned against - e.g.
    the 1st of this month for 'Monthly', so contributions can be
    added up separately per period even when a user splits one
    period's planned amount across several smaller top-ups (today
    RM300, another day RM150, ...).
    """

    today = date.today()

    if frequency == "Daily":
        start = today

    elif frequency == "Weekly":
        start = today - timedelta(days=today.weekday())

    else:
        start = today.replace(day=1)

    return start.isoformat()


def _create_notification(cursor, user_id, notif_type, title, message, icon, tone):
    """
    Inserts one notification row using the caller's own cursor/
    connection, so it commits atomically with whatever triggered it
    (e.g. the contribution that completed a goal) rather than as a
    separate, possibly-lost write.
    """

    cursor.execute("""
        INSERT INTO notifications (
            user_id, type, title, message, icon, tone, created_at
        )
        VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
    """, (user_id, notif_type, title, message, icon, tone))


def _auto_complete_if_reached(goal, cursor):
    """
    Flips an Active/Paused goal to Completed in place (DB + the dict
    passed in) once its total_contributed has ever reached
    target_amount. Called on every read, not just when a contribution
    is added, so a goal that reached its target before this rule
    existed - or whose status was read from a stale cache - still
    gets caught up rather than staying stuck Active forever.

    Returns True only when THIS call is the one that made the switch,
    so a caller that also wants to raise a one-time "goal reached"
    notification (add_goal_contribution() below) can tell that apart
    from a read-path call that's merely confirming a goal already
    completed earlier.
    """

    if goal.get("status") not in ("Active", "Paused"):
        return False

    if not goal.get("target_amount") or goal["target_amount"] <= 0:
        return False

    if goal.get("total_contributed", 0) < goal["target_amount"]:
        return False

    cursor.execute("""
        UPDATE savings_goals SET status = 'Completed' WHERE goal_id = ?
    """, (goal["goal_id"],))

    goal["status"] = "Completed"

    return True


def _attach_period_progress(goal, cursor):
    """
    How much of THIS period's planned contribution has already been
    added, and how much is left - separate from saved_amount, which
    is the goal's all-time total. Lets the UI show 'RM1,200 left to
    contribute this month' even when several smaller transfers
    already happened this month.
    """

    period_start = _period_start(goal.get("contribution_frequency") or "Monthly")

    cursor.execute("""
        SELECT COALESCE(SUM(amount), 0) AS period_saved
        FROM savings_goal_contributions
        WHERE goal_id = ? AND contribution_date >= ?
    """, (goal["goal_id"], period_start))

    period_saved = cursor.fetchone()["period_saved"]

    goal["period_saved"] = period_saved

    goal["period_remaining"] = max(
        (goal.get("contribution_amount") or 0) - period_saved, 0
    )

    return goal


# saved_amount (net SUM of all contributions/withdrawals) answers
# "how much can I actually use right now" - it goes down when money
# is spent from the goal, which makes a goal that was fully saved and
# then partly spent look like it regressed below 100%. total_contributed
# (SUM of positive rows only) and total_used (SUM of negative rows,
# as a positive number) let the frontend show "goal reached" based on
# whether the target was EVER fully saved, independent of anything
# spent from it since - and show the used/available split explicitly
# rather than folding them into one number.

def get_savings_goals(user_id):

    connection = get_connection()

    cursor = connection.cursor()

    cursor.execute("""
        SELECT
            g.*,
            COALESCE(SUM(c.amount), 0) AS saved_amount,
            COALESCE(SUM(CASE WHEN c.amount > 0 THEN c.amount ELSE 0 END), 0) AS total_contributed,
            COALESCE(SUM(CASE WHEN c.amount < 0 THEN -c.amount ELSE 0 END), 0) AS total_used
        FROM savings_goals g
        LEFT JOIN savings_goal_contributions c
            ON c.goal_id = g.goal_id
        WHERE g.user_id = ? AND g.status != 'Deleted'
        GROUP BY g.goal_id
        ORDER BY g.goal_id ASC
    """, (user_id,))

    goals = [dict(row) for row in cursor.fetchall()]

    for goal in goals:
        _auto_complete_if_reached(goal, cursor)
        _attach_period_progress(goal, cursor)

    connection.commit()

    connection.close()

    return goals


def get_savings_goal_by_id(goal_id, user_id):

    connection = get_connection()

    cursor = connection.cursor()

    cursor.execute("""
        SELECT
            g.*,
            COALESCE(SUM(c.amount), 0) AS saved_amount,
            COALESCE(SUM(CASE WHEN c.amount > 0 THEN c.amount ELSE 0 END), 0) AS total_contributed,
            COALESCE(SUM(CASE WHEN c.amount < 0 THEN -c.amount ELSE 0 END), 0) AS total_used
        FROM savings_goals g
        LEFT JOIN savings_goal_contributions c
            ON c.goal_id = g.goal_id
        WHERE g.goal_id = ? AND g.user_id = ?
        GROUP BY g.goal_id
    """, (goal_id, user_id))

    row = cursor.fetchone()

    if not row:
        connection.close()
        return None

    goal = dict(row)

    _auto_complete_if_reached(goal, cursor)
    _attach_period_progress(goal, cursor)

    connection.commit()

    connection.close()

    return goal


def update_savings_goal(
    goal_id, user_id, name, icon, target_amount, target_date,
    contribution_amount, contribution_frequency, monthly_contribution,
    linked_category
):

    connection = get_connection()

    cursor = connection.cursor()

    cursor.execute("""
        UPDATE savings_goals
        SET name = ?, icon = ?, target_amount = ?, target_date = ?,
            contribution_amount = ?, contribution_frequency = ?,
            monthly_contribution = ?, linked_category = ?
        WHERE goal_id = ? AND user_id = ?
    """, (
        name, icon, target_amount, target_date,
        contribution_amount, contribution_frequency, monthly_contribution,
        linked_category, goal_id, user_id
    ))

    updated = cursor.rowcount > 0

    connection.commit()

    connection.close()

    return updated


def delete_savings_goal(goal_id, user_id):

    connection = get_connection()

    cursor = connection.cursor()

    cursor.execute("""
        UPDATE savings_goals SET status = 'Deleted'
        WHERE goal_id = ? AND user_id = ?
    """, (goal_id, user_id))

    deleted = cursor.rowcount > 0

    connection.commit()

    connection.close()

    return deleted


def set_goal_pause_state(goal_id, user_id, paused):
    """
    Toggles a goal between 'Active' and 'Paused' - no money moves,
    it just stops nagging for the planned contribution. Only valid
    from those two states, so a Completed/Closed/Deleted goal can't
    be paused or resumed back into circulation this way.
    """

    connection = get_connection()

    cursor = connection.cursor()

    new_status = "Paused" if paused else "Active"

    cursor.execute("""
        UPDATE savings_goals SET status = ?
        WHERE goal_id = ? AND user_id = ? AND status IN ('Active', 'Paused')
    """, (new_status, goal_id, user_id))

    updated = cursor.rowcount > 0

    connection.commit()

    connection.close()

    return updated


def finish_savings_goal(goal_id, user_id, new_status, resolution, transfer_to_goal_id=None):
    """
    Marks a goal 'Completed' or 'Closed' and settles whatever money
    is still sitting in it, per resolution:

    - 'keep': leave it as-is, still associated with this (now
      finished) goal - visible in its history/balance.
    - 'transfer': move the entire current balance to another of the
      user's still-open goals, as a Transfer_Out/Transfer_In pair.
    - 'return': move the entire current balance out of the goal
      system entirely, as a negative 'Returned' row - this nets
      against that month's goal contributions the same way a
      Withdrawal does, so it increases Available Balance instead of
      being tracked as any goal's savings.

    Returns (success, error_message).
    """

    goal = get_savings_goal_by_id(goal_id, user_id)

    if not goal:
        return False, "Savings goal not found."

    amount = goal["saved_amount"]
    today_str = date.today().isoformat()

    connection = get_connection()

    cursor = connection.cursor()

    if resolution == "transfer":

        if not transfer_to_goal_id:
            connection.close()
            return False, "Please choose a goal to transfer to."

        target = get_savings_goal_by_id(transfer_to_goal_id, user_id)

        if not target:
            connection.close()
            return False, "The goal to transfer to was not found."

        if target["goal_id"] == goal["goal_id"]:
            connection.close()
            return False, "Cannot transfer a goal's savings to itself."

        if target["status"] not in ("Active", "Paused"):
            connection.close()
            return False, "Can only transfer to an active or paused goal."

        if amount > 0:

            cursor.execute("""
                INSERT INTO savings_goal_contributions (
                    goal_id, user_id, amount, contribution_date, type
                )
                VALUES (?, ?, ?, ?, 'Transfer_Out')
            """, (goal_id, user_id, -amount, today_str))

            cursor.execute("""
                INSERT INTO savings_goal_contributions (
                    goal_id, user_id, amount, contribution_date, type
                )
                VALUES (?, ?, ?, ?, 'Transfer_In')
            """, (transfer_to_goal_id, user_id, amount, today_str))

    elif resolution == "return":

        if amount > 0:

            cursor.execute("""
                INSERT INTO savings_goal_contributions (
                    goal_id, user_id, amount, contribution_date, type
                )
                VALUES (?, ?, ?, ?, 'Returned')
            """, (goal_id, user_id, -amount, today_str))

    elif resolution != "keep":

        connection.close()
        return False, "resolution must be 'keep', 'transfer' or 'return'."

    cursor.execute("""
        UPDATE savings_goals SET status = ?
        WHERE goal_id = ? AND user_id = ?
    """, (new_status, goal_id, user_id))

    connection.commit()

    connection.close()

    return True, None


def add_goal_contribution(user_id, goal_id, amount, contribution_date, contribution_type="Manual"):
    """
    Records one row in savings_goal_contributions - the user's own
    money moving into savings, not an expense - so it never inflates
    Expense Ratio. A goal's saved_amount is always the sum of its
    rows here, never a manually-edited number.

    contribution_type is 'Manual' for a regular Add Money top-up, or
    'Initial' for savings the user already had before creating the
    goal in this app (see savings_goals.py's create_goal()) - both
    just add to saved_amount the same way, the type only affects how
    Contribution History labels the row.
    """

    connection = get_connection()

    cursor = connection.cursor()

    cursor.execute("""
        INSERT INTO savings_goal_contributions (
            goal_id, user_id, amount, contribution_date, type
        )
        VALUES (?, ?, ?, ?, ?)
    """, (
        goal_id, user_id, amount, contribution_date, contribution_type
    ))

    contribution_id = cursor.lastrowid

    # Reaching the target completes the goal on its own - no separate
    # "Mark Complete" action needed. _auto_complete_if_reached() also
    # runs on every read (get_savings_goals/get_savings_goal_by_id),
    # so this isn't the only place that catches it, but doing it here
    # too means the very next read already sees 'Completed' rather
    # than depending on a second query to notice. The notification is
    # raised only here though, not from a read - a GET request should
    # never be the thing that creates a record a user will see.
    cursor.execute("""
        SELECT g.*, COALESCE(SUM(CASE WHEN c.amount > 0 THEN c.amount ELSE 0 END), 0) AS total_contributed
        FROM savings_goals g
        LEFT JOIN savings_goal_contributions c ON c.goal_id = g.goal_id
        WHERE g.goal_id = ?
        GROUP BY g.goal_id
    """, (goal_id,))
    goal_row = cursor.fetchone()

    if goal_row:

        goal = dict(goal_row)
        just_completed = _auto_complete_if_reached(goal, cursor)

        if just_completed:
            _create_notification(
                cursor,
                user_id,
                "goal_completed",
                "Savings Goal Reached!",
                f"{goal['name']} goal reached - nice work!",
                "celebration",
                "success"
            )

    connection.commit()

    connection.close()

    return contribution_id


def get_goal_contributions(goal_id, user_id):
    """
    Full contribution history for one goal, newest first - backs the
    Goal Details view. Scoped by user_id too so one user can't read
    another's goal by guessing a goal_id.
    """

    connection = get_connection()

    cursor = connection.cursor()

    cursor.execute("""
        SELECT c.contribution_id, c.contribution_date, c.amount, c.type
        FROM savings_goal_contributions c
        JOIN savings_goals g ON g.goal_id = c.goal_id
        WHERE c.goal_id = ? AND g.user_id = ?
        ORDER BY c.contribution_date DESC, c.contribution_id DESC
    """, (goal_id, user_id))

    contributions = [dict(row) for row in cursor.fetchall()]

    connection.close()

    return contributions


# ==========================================================
# Notifications
# ==========================================================
# Persisted events (see notifications table + _create_notification()
# above) - distinct from the Dashboard's budget/balance alerts, which
# stay purely computed from numbers it already has, never stored.

def get_notifications(user_id, limit=20):

    connection = get_connection()

    cursor = connection.cursor()

    cursor.execute("""
        SELECT notification_id, type, title, message, icon, tone,
               is_read, created_at
        FROM notifications
        WHERE user_id = ?
        ORDER BY notification_id DESC
        LIMIT ?
    """, (user_id, limit))

    notifications = [dict(row) for row in cursor.fetchall()]

    connection.close()

    return notifications


def mark_all_notifications_read(user_id):

    connection = get_connection()

    cursor = connection.cursor()

    cursor.execute("""
        UPDATE notifications SET is_read = 1
        WHERE user_id = ? AND is_read = 0
    """, (user_id,))

    connection.commit()

    connection.close()


def mark_notification_read(notification_id, user_id):

    connection = get_connection()

    cursor = connection.cursor()

    cursor.execute("""
        UPDATE notifications SET is_read = 1
        WHERE notification_id = ? AND user_id = ?
    """, (notification_id, user_id))

    connection.commit()

    connection.close()


# ==========================================================
# Onboarding Monthly Savings Target (financial_goals table -
# a single shared target across the goal types a user picked
# during onboarding, e.g. "Emergency Fund"/"Debt Payoff" -
# not to be confused with the named goals above)
# ==========================================================

def get_savings_goal(user_id):

    connection = get_connection()

    cursor = connection.cursor()

    cursor.execute("""
        SELECT monthly_savings_target FROM financial_goals
        WHERE user_id = ? AND status = 'Active'
            AND monthly_savings_target IS NOT NULL
        ORDER BY goal_id ASC
        LIMIT 1
    """, (user_id,))

    row = cursor.fetchone()

    connection.close()

    return row["monthly_savings_target"] if row else 0


def update_savings_target(user_id, monthly_savings_target):

    connection = get_connection()

    cursor = connection.cursor()

    cursor.execute("""
        UPDATE financial_goals
        SET monthly_savings_target = ?
        WHERE user_id = ? AND status = 'Active'
    """, (monthly_savings_target, user_id))

    if cursor.rowcount == 0:

        cursor.execute("""
            INSERT INTO financial_goals (user_id, goal_type, monthly_savings_target, status)
            VALUES (?, 'General Savings', ?, 'Active')
        """, (user_id, monthly_savings_target))

    connection.commit()

    connection.close()


# ==========================================================
# Recurring Monthly Income
# ==========================================================

def get_recurring_income_settings(user_id):

    connection = get_connection()

    cursor = connection.cursor()

    cursor.execute("""
        SELECT * FROM recurring_income_settings WHERE user_id = ?
    """, (user_id,))

    row = cursor.fetchone()

    connection.close()

    return dict(row) if row else None


def update_recurring_income_settings(
    user_id, enabled, amount, day_of_month, category, effective_from_month
):

    connection = get_connection()

    cursor = connection.cursor()

    cursor.execute("""
        INSERT INTO recurring_income_settings (
            user_id, enabled, amount, day_of_month, category,
            effective_from_month, updated_at
        )
        VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
        ON CONFLICT (user_id) DO UPDATE SET
            enabled = excluded.enabled,
            amount = excluded.amount,
            day_of_month = excluded.day_of_month,
            category = excluded.category,
            effective_from_month = excluded.effective_from_month,
            updated_at = excluded.updated_at
    """, (user_id, int(enabled), amount, day_of_month, category, effective_from_month))

    connection.commit()

    connection.close()


def has_income_logged_for_month(user_id, category, month):
    """
    Whether an Income row already exists in `category` for `month` -
    manual or auto-created, doesn't matter which. Used both to decide
    whether to materialize recurring income for a month, and (in
    settings.py) whether the current month already counts as
    "settled" when a recurring amount changes.
    """

    connection = get_connection()

    cursor = connection.cursor()

    cursor.execute("""
        SELECT 1 FROM expenses
        WHERE user_id = ? AND type = 'Income' AND category = ?
            AND substr(expense_date, 1, 7) = ?
        LIMIT 1
    """, (user_id, category, month))

    exists = cursor.fetchone() is not None

    connection.close()

    return exists


def ensure_recurring_income_for_month(user_id, month):
    """
    Idempotent check-and-create: if this user has recurring income
    enabled, the configured day has arrived (for the current month -
    any fully past month qualifies outright), and `month` doesn't
    already have an Income row in that category (manual or
    auto-created, doesn't matter which), insert one as a perfectly
    ordinary, editable Income expense row - no special flag marks it
    as auto-created, by design, since the user should be able to
    treat/edit it exactly like anything they typed in themselves.

    Never touches a month before effective_from_month, and never
    updates/removes a row that's already there - "forward only",
    changing the recurring amount never rewrites a month that already
    has its own Income row. Returns True if a row was created.
    """

    settings = get_recurring_income_settings(user_id)

    if not settings or not settings["enabled"]:
        return False

    if not settings["effective_from_month"] or month < settings["effective_from_month"]:
        return False

    current_month = date.today().strftime("%Y-%m")

    if month > current_month:
        return False

    if month == current_month and date.today().day < settings["day_of_month"]:
        return False

    if has_income_logged_for_month(user_id, settings["category"], month):
        return False

    expense_date = f"{month}-{settings['day_of_month']:02d}"

    add_expense(
        user_id, expense_date, settings["category"], "Recurring Income",
        settings["amount"], expense_type="Income"
    )

    return True


# ==========================================================
# Onboarding: Preferences + Goals
# ==========================================================

def save_preferences(
    user_id,
    financial_feeling,
    habit_difficulty,
    reminder_enabled,
    reminder_frequency,
    reminder_day,
    reminder_time
):

    connection = get_connection()

    cursor = connection.cursor()

    cursor.execute("""
        INSERT INTO user_preferences (
            user_id, financial_feeling, habit_difficulty,
            reminder_enabled, reminder_frequency, reminder_day,
            reminder_time
        )
        VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT (user_id) DO UPDATE SET
            financial_feeling = excluded.financial_feeling,
            habit_difficulty = excluded.habit_difficulty,
            reminder_enabled = excluded.reminder_enabled,
            reminder_frequency = excluded.reminder_frequency,
            reminder_day = excluded.reminder_day,
            reminder_time = excluded.reminder_time
    """, (
        user_id, financial_feeling, habit_difficulty,
        int(reminder_enabled), reminder_frequency, reminder_day,
        reminder_time
    ))

    connection.commit()

    connection.close()


def get_preferences(user_id):

    connection = get_connection()

    cursor = connection.cursor()

    cursor.execute("""
        SELECT * FROM user_preferences WHERE user_id = ?
    """, (user_id,))

    row = cursor.fetchone()

    connection.close()

    return dict(row) if row else None


def save_goals(user_id, goal_types, monthly_savings_target):

    connection = get_connection()

    cursor = connection.cursor()

    cursor.execute("""
        DELETE FROM financial_goals WHERE user_id = ?
    """, (user_id,))

    # With no goal type picked, the monthly savings target is still kept
    # under 'General Savings' - otherwise it would be lost and every
    # analysis would treat the user as saving nothing
    if not goal_types and monthly_savings_target is not None:
        goal_types = ["General Savings"]

    for goal_type in goal_types:

        cursor.execute("""
            INSERT INTO financial_goals (
                user_id, goal_type, monthly_savings_target, status
            )
            VALUES (?, ?, ?, 'Active')
        """, (user_id, goal_type, monthly_savings_target))

    connection.commit()

    connection.close()


def get_goals(user_id):

    connection = get_connection()

    cursor = connection.cursor()

    cursor.execute("""
        SELECT * FROM financial_goals
        WHERE user_id = ? AND status = 'Active'
        ORDER BY goal_id ASC
    """, (user_id,))

    rows = cursor.fetchall()

    connection.close()

    return [dict(row) for row in rows]


# ==========================================================
# Budgets
# ==========================================================

def upsert_budget(user_id, month, category, budget_amount):

    connection = get_connection()

    cursor = connection.cursor()

    cursor.execute("""
        INSERT INTO budgets (user_id, month, category, budget_amount)
        VALUES (?, ?, ?, ?)
        ON CONFLICT (user_id, month, category) DO UPDATE SET
            budget_amount = excluded.budget_amount
    """, (user_id, month, category, budget_amount))

    connection.commit()

    connection.close()


def get_budgets(user_id, month):

    connection = get_connection()

    cursor = connection.cursor()

    cursor.execute("""
        SELECT category, budget_amount
        FROM budgets
        WHERE user_id = ? AND month = ?
    """, (user_id, month))

    rows = cursor.fetchall()

    connection.close()

    return {row["category"]: row["budget_amount"] for row in rows}


def delete_budgets_for_month(user_id, month):

    connection = get_connection()

    cursor = connection.cursor()

    cursor.execute("""
        DELETE FROM budgets WHERE user_id = ? AND month = ?
    """, (user_id, month))

    connection.commit()

    connection.close()


# Suggests a starting budget per category from recent real spending,
# for the Create/Edit Budget modal's "Recommended" hints - the
# average of that category's income-funded actual spend (same
# definition Budget vs Actual uses) over the 3 months before `month`,
# with months that had no spending in a category counting as RM0
# (so a category spent in only 1 of the last 3 months still gets a
# conservative, not inflated, suggestion).
def get_recommended_budgets(user_id, month):

    totals_by_category = {}

    past_month = month

    for _ in range(3):

        past_month = previous_month_str(past_month)

        for expense in list_expenses(user_id, month=past_month):

            income_funded_amount, _ = split_expense_by_funding_source(expense)

            totals_by_category[expense["category"]] = (
                totals_by_category.get(expense["category"], 0) + income_funded_amount
            )

    return {
        category: round(total / 3 / 10) * 10
        for category, total in totals_by_category.items()
    }


def get_budget_history(user_id, months=6):

    history = []

    month = date.today().strftime("%Y-%m")

    for _ in range(months):

        budget_amounts = get_budgets(user_id, month)
        expenses = list_expenses(user_id, month=month)

        total_budget = sum(budget_amounts.values())
        total_actual = sum(
            split_expense_by_funding_source(expense)[0] for expense in expenses
        )

        history.append({
            "month": month,
            "total_budget": total_budget,
            "total_actual": total_actual,
            "utilisation": (total_actual / total_budget) if total_budget else 0
        })

        month = previous_month_str(month)

    history.reverse()

    return history


# ==========================================================
# Check-Ins
# ==========================================================

def set_checkin(user_id, checkin_date, completed_at):

    connection = get_connection()

    cursor = connection.cursor()

    cursor.execute("""
        INSERT INTO check_ins (user_id, checkin_date, status, completed_at)
        VALUES (?, ?, 'Completed', ?)
        ON CONFLICT (user_id, checkin_date) DO UPDATE SET
            status = 'Completed',
            completed_at = excluded.completed_at
    """, (user_id, checkin_date, completed_at))

    connection.commit()

    connection.close()


def get_checkin_history(user_id, days):

    connection = get_connection()

    cursor = connection.cursor()

    cursor.execute("""
        SELECT checkin_date, status, completed_at
        FROM check_ins
        WHERE user_id = ?
        ORDER BY checkin_date DESC
        LIMIT ?
    """, (user_id, days))

    rows = cursor.fetchall()

    connection.close()

    return [dict(row) for row in rows]


# ==========================================================
# Run Database Creation
# ==========================================================

if __name__ == "__main__":

    create_tables()

    print(
        "SQLite database and tables created successfully."
    )

    print(
        f"Database location: {DATABASE_PATH}"
    )