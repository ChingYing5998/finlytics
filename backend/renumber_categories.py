# ==========================================================
# renumber_categories.py
# Make category and budget IDs continuous again (1, 2, 3, ...)
# ==========================================================
# Renumbers category and budget IDs in their current order (safe, as nothing links to them by ID).
# Usage: python renumber_categories.py  (stop the backend first; a backup is saved first)

import os
import shutil
import sqlite3
from datetime import datetime


BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATABASE_PATH = os.path.join(BASE_DIR, "finance.db")


def main():

    if not os.path.exists(DATABASE_PATH):
        print(f"No database found at {DATABASE_PATH}")
        return

    backup = os.path.join(BASE_DIR, f"finance_backup_{datetime.now():%Y%m%d_%H%M%S}.db")
    shutil.copyfile(DATABASE_PATH, backup)
    print(f"Backup saved: {backup}")

    connection = sqlite3.connect(DATABASE_PATH)
    cursor = connection.cursor()

    for table, key in (("categories", "category_id"), ("budgets", "budget_id")):

        before = cursor.execute(f"SELECT COUNT(*), MAX({key}) FROM {table}").fetchone()

        # Ascending order, and each new ID is never larger than the old one, so no two rows ever
        # share an ID while this runs.
        old_ids = [row[0] for row in cursor.execute(f"SELECT {key} FROM {table} ORDER BY {key}")]
        for new_id, old_id in enumerate(old_ids, start=1):
            if new_id != old_id:
                cursor.execute(f"UPDATE {table} SET {key} = ? WHERE {key} = ?", (new_id, old_id))

        # The counter for the next new row
        cursor.execute(
            f"UPDATE sqlite_sequence SET seq = (SELECT IFNULL(MAX({key}), 0) FROM {table}) WHERE name = ?",
            (table,)
        )

        connection.commit()

        print(f"{table}: {before[0]} rows, highest ID was {before[1]} -> now IDs 1 to {len(old_ids)}")

    connection.close()
    print("Done. Nothing else in the database was changed.")


if __name__ == "__main__":
    main()
