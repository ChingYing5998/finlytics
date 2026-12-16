# Intelligence-Based Personal Finance Management System for Spending Behaviour Analysis and Personalised Financial Recommendations

Final Year Project prototype.

Finlytics is a web application that lets users record their income and expenses, set budgets and savings goals, and analyse their monthly spending. A pre-trained TabPFN v3 model classifies each month as **Healthy**, **Moderate** or **Unhealthy** spending behaviour, SHAP explains the result, and the system gives personalised recommendations and a suggested financial plan.

## Folder structure

| Folder / file | What it is for |
|---|---|
| `notebooks/Train Model.ipynb` | Data analysis and model training: data importing, preprocessing, feature engineering, clustering (labels), model building, evaluation, SHAP and deployment model |
| `dataset/` | Indian Personal Finance and Spending Habits dataset (Kaggle) and the TabPFN v3 checkpoint used by the notebook |
| `results/` | Result tables saved by the notebook (the backend reads `06_deployed_model_benchmark.csv`) |
| `figures/` | Charts saved by the notebook (EDA, clustering, confusion matrices, SHAP) |
| `backend/` | Flask backend (REST API, SQLite database, prediction, SHAP, recommendations, PDF and CSV export) |
| `backend/tests/` | White-box tests (pytest) and the function coverage script |
| `frontend/` | React website (Vite) |
| `.devcontainer/` | Setup and start scripts for running the system in GitHub Codespaces |

Not included in the repository: the trained model files (`models/`, created by the notebook), the database (`finance.db`, created automatically when the backend starts; its structure is in `backend/schema.sql`) and `backend/.env` (email and Google Sign-In settings).

## Main backend files

| File | Purpose |
|---|---|
| `app.py` | Starts the backend, loads the model and runs the prediction (`/predict`, `/analyse`) |
| `preprocessing.py` | Turns the user's amounts into the model features (Savings Rate, Expense Ratio, Essential Spending Ratio) |
| `shap_utils.py` | Exact SHAP values and the SHAP waterfall plot |
| `recommendation.py` | Recommendations and the suggested financial plan |
| `model_report.py` | Model benchmark and prediction stability check |
| `database.py` | SQLite tables and queries |
| `schema.sql` | Database schema (all tables, columns and keys) as an SQL script |
| `auth.py`, `email_verification.py`, `password_reset.py`, `auth_guard.py`, `mailer.py` | Sign up, login, Google Sign-In, email verification and password reset |
| `expenses.py`, `budgets.py`, `savings_goals.py`, `categories.py`, `settings.py`, `onboarding.py` | Transactions, budgets, savings goals, categories and settings |
| `dashboard.py`, `history.py`, `notifications.py`, `reminders.py` | Dashboard, financial history, notifications and reminder emails |
| `report.py`, `export.py` | PDF reports and CSV export |

## How to run on localhost

Requirements: Python 3.12 and Node.js 22.

1. Install the backend packages:
   ```
   pip install -r backend/requirements.txt
   ```
2. Run `notebooks/Train Model.ipynb` from top to bottom. It creates the `models/` folder with the deployed model files.
3. Start the backend (runs on http://127.0.0.1:5000):
   ```
   cd backend
   python app.py
   ```
4. In a second terminal, start the website (opens on http://localhost:5173):
   ```
   cd frontend
   npm install
   npm run dev
   ```

Optional: create `backend/.env` with `MAIL_USERNAME` and `MAIL_PASSWORD` (Gmail SMTP) to send verification and password reset emails, and `GOOGLE_CLIENT_ID` for Google Sign-In. Without email settings, the verification and reset links are shown on screen instead.

## How to run in GitHub Codespaces

1. Create a Codespace on this repository. The packages are installed automatically (about 5 to 10 minutes).
2. Upload the `models/` folder to the project root.
3. Run:
   ```
   bash .devcontainer/start.sh
   ```
   The website and backend run together on port 7860, and the terminal shows the link.

## Running the tests

Install the test packages once, then run the tests from `backend/`:

```
pip install pytest pytest-cov
cd backend
python -m pytest tests -v
```

To see the line and branch coverage of each tested function:

```
python -m pytest tests -v --cov=. --cov-branch --cov-report=json
python tests/function_coverage.py
```
