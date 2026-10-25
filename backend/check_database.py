# ==========================================================
# check_database.py
# Check Saved SQLite Data
# ==========================================================

import sqlite3
import os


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
# Connect to Database
# ==========================================================

connection = sqlite3.connect(
    DATABASE_PATH
)

cursor = connection.cursor()


# ==========================================================
# Check Financial Data
# ==========================================================

print("\n===== FINANCIAL DATA =====")

cursor.execute("""
    SELECT *
    FROM financial_data
""")

financial_data = cursor.fetchall()

for row in financial_data:

    print(row)


# ==========================================================
# Check Predictions
# ==========================================================

print("\n===== PREDICTIONS =====")

cursor.execute("""
    SELECT *
    FROM predictions
""")

predictions = cursor.fetchall()

for row in predictions:

    print(row)


# ==========================================================
# Check SHAP Explanations
# ==========================================================

print("\n===== SHAP EXPLANATIONS =====")

cursor.execute("""
    SELECT *
    FROM shap_explanations
""")

shap_data = cursor.fetchall()

for row in shap_data:

    print(row)


# ==========================================================
# Check Recommendations
# ==========================================================

print("\n===== RECOMMENDATIONS =====")

cursor.execute("""
    SELECT *
    FROM recommendations
""")

recommendations = cursor.fetchall()

for row in recommendations:

    print(row)


# ==========================================================
# Close Connection
# ==========================================================

connection.close()

print("\nDatabase check completed.")
