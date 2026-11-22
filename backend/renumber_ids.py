# ==========================================================
# renumber_ids.py
# Make IDs continuous again (1, 2, 3, ...)
# ==========================================================
# Renumbers IDs after deletions and updates every linked column, so new rows continue from the last number.
# Usage: python renumber_ids.py  (stop the backend first; a backup is saved first)

import os
import shutil
import sqlite3
from datetime import datetime


BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATABASE_PATH = os.path.join(BASE_DIR, "finance.db")

# (table, id column, [(table that points to it, its column), ...]) Parents come before the tables
# that point to them.
TABLES = [
    ("categories", "category_id", []),
    ("budgets", "budget_id", []),
    ("financial_data", "financial_id", [("predictions", "financial_id")]),
    ("predictions", "prediction_id", [("shap_explanations", "prediction_id"),
                                      ("recommendations", "prediction_id")]),
    ("shap_explanations", "shap_id", []),
    ("recommendations", "recommendation_id", []),
]


def main():

    if not os.path.exists(DATABASE_PATH):
        print(f"No database found at {DATABASE_PATH}")
        return

    backup = os.path.join(BASE_DIR, f"finance_backup_{datetime.now():%Y%m%d_%H%M%S}.db")
    shutil.copyfile(DATABASE_PATH, backup)
    print(f"Backup saved: {backup}")

    connection = sqlite3.connect(DATABASE_PATH)
    cursor = connection.cursor()

    for table, key, children in TABLES:

        old_ids = [row[0] for row in cursor.execute(f"SELECT {key} FROM {table} ORDER BY {key}")]
        highest = old_ids[-1] if old_ids else 0

        # Ascending order, and each new ID is never larger than the old one, so no two rows ever
        # share an ID while this runs.
        for new_id, old_id in enumerate(old_ids, start=1):
            if new_id == old_id:
                continue
            for child, column in children:
                cursor.execute(f"UPDATE {child} SET {column} = ? WHERE {column} = ?", (new_id, old_id))
            cursor.execute(f"UPDATE {table} SET {key} = ? WHERE {key} = ?", (new_id, old_id))

        # The counter for the next new row
        cursor.execute("DELETE FROM sqlite_sequence WHERE name = ?", (table,))
        cursor.execute("INSERT INTO sqlite_sequence (name, seq) VALUES (?, ?)", (table, len(old_ids)))

        connection.commit()

        print(f"{table}: {len(old_ids)} rows, highest ID was {highest} -> now 1 to {len(old_ids)}")

    connection.close()
    print("Done. Every analysis is still linked to its amounts, SHAP values and recommendations.")


if __name__ == "__main__":
    main()
