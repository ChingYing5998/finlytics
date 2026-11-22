# ==========================================================
# clear_analyses.py
# Clear the Spending Analysis History (e.g. before UAT)
# ==========================================================
# Deletes every saved analysis - predictions, their SHAP values, recommendations and the amounts
# each analysis used (financial_data) - and keeps everything else: users, categories, expenses,
# budgets, savings goals, the savings target, recurring income and settings.
# Usage: python clear_analyses.py [user_id]  (a backup is saved first)

import os
import shutil
import sqlite3
import sys
from datetime import datetime


BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATABASE_PATH = os.path.join(BASE_DIR, "finance.db")

# Child tables first, so nothing is left pointing at a deleted row
ANALYSIS_TABLES = ["shap_explanations", "recommendations", "predictions", "financial_data"]


def main():

    if not os.path.exists(DATABASE_PATH):
        print(f"No database found at {DATABASE_PATH}")
        return

    user_id = int(sys.argv[1]) if len(sys.argv) > 1 else None
    who = f"user {user_id}" if user_id else "ALL users"

    answer = input(f"Delete the spending analysis history of {who}? Type YES to continue: ")
    if answer.strip() != "YES":
        print("Cancelled. Nothing was deleted.")
        return

    backup = os.path.join(BASE_DIR, f"finance_backup_{datetime.now():%Y%m%d_%H%M%S}.db")
    shutil.copyfile(DATABASE_PATH, backup)
    print(f"Backup saved: {backup}")

    connection = sqlite3.connect(DATABASE_PATH)
    cursor = connection.cursor()

    if user_id:
        ids = [row[0] for row in cursor.execute(
            "SELECT prediction_id FROM predictions WHERE user_id = ?", (user_id,)
        )]
        marks = ",".join("?" * len(ids)) or "NULL"
        cursor.execute(f"DELETE FROM shap_explanations WHERE prediction_id IN ({marks})", ids)
        cursor.execute(f"DELETE FROM recommendations WHERE prediction_id IN ({marks})", ids)
        cursor.execute("DELETE FROM predictions WHERE user_id = ?", (user_id,))
        cursor.execute("DELETE FROM financial_data WHERE user_id = ?", (user_id,))
    else:
        for table in ANALYSIS_TABLES:
            cursor.execute(f"DELETE FROM {table}")
            # Start the IDs from 1 again for the next analysis
            cursor.execute("DELETE FROM sqlite_sequence WHERE name = ?", (table,))

    connection.commit()

    for table in ANALYSIS_TABLES:
        count = cursor.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0]
        print(f"  {table}: {count} rows left")

    connection.close()
    print("Done. Expenses, budgets, categories, goals and settings were kept.")


if __name__ == "__main__":
    main()
