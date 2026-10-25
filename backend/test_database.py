import sqlite3
import os


DATABASE_PATH = os.path.join(
    os.path.dirname(
        os.path.dirname(
            os.path.abspath(__file__)
        )
    ),
    "finance.db"
)


connection = sqlite3.connect(
    DATABASE_PATH
)

cursor = connection.cursor()


cursor.execute("""
    SELECT name
    FROM sqlite_master
    WHERE type='table'
    ORDER BY name
""")


tables = cursor.fetchall()


print("SQLite tables:")

for table in tables:
    print("-", table[0])


connection.close()