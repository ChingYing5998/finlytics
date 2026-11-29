# ==========================================================
# delete_user.py
# Delete a User and All Their Related Data
# ==========================================================
# Usage: python delete_user.py <user_id>

import sqlite3
import os
import shutil
import sys
from datetime import datetime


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
# Read user_id From The Command Line
# ==========================================================

if len(sys.argv) != 2:
    print("Usage: python delete_user.py <user_id>")
    sys.exit(1)

try:
    user_id = int(sys.argv[1])

except ValueError:
    print("user_id must be a number.")
    sys.exit(1)


# ==========================================================
# Connect to Database
# ==========================================================

connection = sqlite3.connect(
    DATABASE_PATH
)

cursor = connection.cursor()


# ==========================================================
# Confirm the User Exists
# ==========================================================

cursor.execute("""
    SELECT name, email
    FROM users
    WHERE user_id = ?
""", (user_id,))

user_row = cursor.fetchone()

if not user_row:
    print(f"No user found with user_id={user_id}. Nothing to do.")
    connection.close()
    sys.exit(0)

answer = input(f"Delete user_id={user_id} ({user_row[0]}, {user_row[1]}) and ALL their data? Type YES to continue: ")

if answer.strip() != "YES":
    print("Cancelled. Nothing was deleted.")
    connection.close()
    sys.exit(0)

backup = os.path.join(BASE_DIR, f"finance_backup_{datetime.now():%Y%m%d_%H%M%S}.db")
shutil.copyfile(DATABASE_PATH, backup)
print(f"Backup saved: {backup}")

print(f"Deleting user_id={user_id} ({user_row[0]}, {user_row[1]}) and all related data...")


# ==========================================================
# Delete SHAP Explanations / Recommendations
# ==========================================================
# These two tables reference prediction_id, not user_id directly, so this user's own predictions
# have to be looked up first.

cursor.execute("""
    SELECT prediction_id
    FROM predictions
    WHERE user_id = ?
""", (user_id,))

prediction_ids = [row[0] for row in cursor.fetchall()]

if prediction_ids:
    placeholders = ",".join("?" * len(prediction_ids))
    cursor.execute(
        f"DELETE FROM shap_explanations WHERE prediction_id IN ({placeholders})",
        prediction_ids
    )

    print(f"shap_explanations: deleted {cursor.rowcount} rows")
    cursor.execute(
        f"DELETE FROM recommendations WHERE prediction_id IN ({placeholders})",
        prediction_ids
    )

    print(f"recommendations: deleted {cursor.rowcount} rows")


# ==========================================================
# Delete Everything That References user_id Directly
# ==========================================================

TABLES_WITH_USER_ID = [
    "financial_data",
    "predictions",
    "expenses",
    "categories",
    "user_preferences",
    "financial_goals",
    "budgets",
    "savings_goals",
    "savings_goal_contributions",
    "password_resets",
    "email_verification_tokens",
    "notifications",
    "recurring_income_settings",
    "recurring_expenses",
]

# recurring_expense_log has no user_id column, so it is cleared through the user's recurring bills
cursor.execute("""
    DELETE FROM recurring_expense_log
    WHERE recurring_id IN (SELECT recurring_id FROM recurring_expenses WHERE user_id = ?)
""", (user_id,))

for table in TABLES_WITH_USER_ID:
    cursor.execute(f"DELETE FROM {table} WHERE user_id = ?", (user_id,))
    print(f"{table}: deleted {cursor.rowcount} rows")


# ==========================================================
# Finally, Delete the User Themselves
# ==========================================================

cursor.execute("DELETE FROM users WHERE user_id = ?", (user_id,))

print(f"users: deleted {cursor.rowcount} row")


# ==========================================================
# Save and Close
# ==========================================================

connection.commit()

connection.close()

print("Done.")