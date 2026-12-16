-- Finlytics database schema (SQLite)
-- The backend creates these tables automatically in finance.db when it starts
-- (create_tables() in backend/database.py). This file shows the same structure.
-- It can also create an empty database by hand. From the project root, run:
--     python -c "import sqlite3; sqlite3.connect('finance.db').executescript(open('backend/schema.sql').read())"

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
    user_id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT UNIQUE NOT NULL,
    password TEXT NOT NULL,
    onboarding_completed INTEGER NOT NULL DEFAULT 0,
    failed_login_attempts INTEGER NOT NULL DEFAULT 0,
    locked_until TEXT,
    auth_provider TEXT NOT NULL DEFAULT 'manual',
    email_verified INTEGER NOT NULL DEFAULT 0
);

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
    Miscellaneous REAL DEFAULT 0,
    Healthcare REAL DEFAULT 0,
    Education REAL DEFAULT 0,
    Insurance REAL DEFAULT 0,
    Loan_Repayment REAL DEFAULT 0,
    month TEXT,
    FOREIGN KEY (user_id) REFERENCES users(user_id)
);

CREATE TABLE IF NOT EXISTS predictions (
    prediction_id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER,
    financial_id INTEGER,
    spending_behaviour TEXT NOT NULL,
    Healthy_probability REAL,
    Moderate_probability REAL,
    Unhealthy_probability REAL,
    created_at TEXT,
    stability_json TEXT,
    FOREIGN KEY (financial_id) REFERENCES financial_data(financial_id),
    FOREIGN KEY (user_id) REFERENCES users(user_id)
);

CREATE TABLE IF NOT EXISTS shap_explanations (
    shap_id INTEGER PRIMARY KEY AUTOINCREMENT,
    prediction_id INTEGER,
    Savings_Rate REAL,
    Expense_Ratio REAL,
    Essential_Spending_Ratio REAL,
    FOREIGN KEY (prediction_id) REFERENCES predictions(prediction_id)
);

CREATE TABLE IF NOT EXISTS recommendations (
    recommendation_id INTEGER PRIMARY KEY AUTOINCREMENT,
    prediction_id INTEGER,
    recommendation TEXT NOT NULL,
    FOREIGN KEY (prediction_id) REFERENCES predictions(prediction_id)
);

CREATE TABLE IF NOT EXISTS expenses (
    expense_id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    expense_date TEXT NOT NULL,
    category TEXT NOT NULL,
    description TEXT,
    amount REAL NOT NULL,
    type TEXT NOT NULL DEFAULT 'Expense',
    funded_by_goal_id INTEGER,
    funded_amount REAL,
    spending_type TEXT,
    recurring_id INTEGER,
    FOREIGN KEY (user_id) REFERENCES users(user_id)
);

CREATE TABLE IF NOT EXISTS categories (
    category_id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    type TEXT NOT NULL,
    name TEXT NOT NULL,
    icon TEXT,
    ml_mapping TEXT,
    is_default INTEGER NOT NULL DEFAULT 0,
    spending_type TEXT,
    UNIQUE (user_id, type, name),
    FOREIGN KEY (user_id) REFERENCES users(user_id)
);

CREATE TABLE IF NOT EXISTS email_verification_tokens (
    verification_id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    token TEXT UNIQUE NOT NULL,
    expires_at TEXT NOT NULL,
    used INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(user_id)
);

CREATE TABLE IF NOT EXISTS user_preferences (
    preference_id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER UNIQUE NOT NULL,
    reminder_enabled INTEGER NOT NULL DEFAULT 0,
    reminder_frequency TEXT NOT NULL DEFAULT 'off',
    reminder_day TEXT,
    reminder_time TEXT,
    FOREIGN KEY (user_id) REFERENCES users(user_id)
);

CREATE TABLE IF NOT EXISTS financial_goals (
    goal_id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    monthly_savings_target REAL,
    status TEXT NOT NULL DEFAULT 'Active',
    FOREIGN KEY (user_id) REFERENCES users(user_id)
);

CREATE TABLE IF NOT EXISTS budgets (
    budget_id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    month TEXT NOT NULL,
    category TEXT NOT NULL,
    budget_amount REAL NOT NULL,
    UNIQUE (user_id, month, category),
    FOREIGN KEY (user_id) REFERENCES users(user_id)
);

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
    contribution_amount REAL,
    contribution_frequency TEXT NOT NULL DEFAULT 'Monthly',
    FOREIGN KEY (user_id) REFERENCES users(user_id)
);

CREATE TABLE IF NOT EXISTS savings_goal_contributions (
    contribution_id INTEGER PRIMARY KEY AUTOINCREMENT,
    goal_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    amount REAL NOT NULL,
    contribution_date TEXT NOT NULL,
    type TEXT NOT NULL DEFAULT 'Manual',
    source_expense_id INTEGER,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (source_expense_id) REFERENCES expenses(expense_id),
    FOREIGN KEY (user_id) REFERENCES users(user_id),
    FOREIGN KEY (goal_id) REFERENCES savings_goals(goal_id)
);

CREATE TABLE IF NOT EXISTS password_resets (
    reset_id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    token TEXT UNIQUE NOT NULL,
    expires_at TEXT NOT NULL,
    used INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(user_id)
);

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
    FOREIGN KEY (user_id) REFERENCES users(user_id)
);

-- Older table kept only so existing databases can be migrated to recurring income rules.
CREATE TABLE IF NOT EXISTS recurring_income_settings (
    setting_id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER UNIQUE NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 0,
    amount REAL NOT NULL DEFAULT 0,
    day_of_month INTEGER NOT NULL DEFAULT 1,
    category TEXT,
    effective_from_month TEXT,
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (user_id) REFERENCES users(user_id)
);

CREATE TABLE IF NOT EXISTS recurring_expenses (
    recurring_id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    category TEXT NOT NULL,
    description TEXT,
    amount REAL NOT NULL,
    day_of_month INTEGER NOT NULL,
    effective_from_month TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    type TEXT NOT NULL DEFAULT 'Expense',
    FOREIGN KEY (user_id) REFERENCES users(user_id)
);

CREATE TABLE IF NOT EXISTS recurring_expense_log (
    recurring_id INTEGER NOT NULL,
    month TEXT NOT NULL,
    PRIMARY KEY (recurring_id, month)
);
