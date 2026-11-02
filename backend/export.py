# ==========================================================
# export.py
# Data Export (Settings -> Data & Privacy -> Export Data)
# ==========================================================
# Bundles the user's own records into a ZIP of CSV files for Excel.
# The export pop-up downloads Transactions and the Monthly Summary;
# the other groups are still available to the API.
# Each group is independent - a user who only wants their raw
# transactions doesn't have to download analysis/recommendation data
# they didn't ask for, and vice versa.

import csv
import io
import traceback
import zipfile
from datetime import date

from flask import Blueprint, request, jsonify, send_file

from database import (
    get_connection,
    get_budgets,
    list_expenses,
    split_expense_by_funding_source,
    get_savings_goals,
    get_goal_contributions_total,
    get_goal_contributions_saved_total,
    get_latest_assessment
)
from preprocessing import compute_financial_profile
from report import _month_range, _custom_month_range


export_bp = Blueprint("export", __name__)

VALID_GROUPS = (
    "transactions", "monthly_summary", "financial_analysis", "recommendations",
    "budgets", "savings_goals"
)

# Needs and wants, the same split as the spending behaviour model
NEED_CATEGORIES = {
    "Rent", "Groceries", "Transport", "Utilities",
    "Healthcare", "Education", "Insurance", "Loan_Repayment"
}
WANT_CATEGORIES = {"Eating_Out", "Entertainment"}


def _need_or_want(category):
    """Need, Want or Other for an expense category."""

    if category in NEED_CATEGORIES:
        return "Need"

    if category in WANT_CATEGORIES:
        return "Want"

    # Everything else counts as Other Spending in the analysis
    return "Other"



def _csv_bytes(fieldnames, rows):

    buffer = io.StringIO()

    writer = csv.DictWriter(buffer, fieldnames=fieldnames)
    writer.writeheader()

    for row in rows:
        writer.writerow(row)

    # utf-8-sig so the RM amounts and the file in general open with
    # correct encoding straight in Excel, not just text editors.
    return buffer.getvalue().encode("utf-8-sig")


def _build_transactions_csv(user_id):

    # Clear columns for Excel: the month, whether each expense was a
    # need or a want, and whether it was paid from income or from a
    # savings goal
    goal_names = {goal["goal_id"]: goal["name"] for goal in get_savings_goals(user_id)}

    connection = get_connection()
    cursor = connection.cursor()

    cursor.execute("""
        SELECT expense_date, type, category, amount, description,
               funded_by_goal_id, funded_amount
        FROM expenses
        WHERE user_id = ?
        ORDER BY expense_date ASC, expense_id ASC
    """, (user_id,))

    rows = [dict(row) for row in cursor.fetchall()]

    connection.close()

    output_rows = []

    for row in rows:

        is_expense = row["type"] == "Expense"

        paid_from = ""
        if is_expense:
            if row["funded_by_goal_id"]:
                goal = goal_names.get(row["funded_by_goal_id"], "a savings goal")
                income_part, _ = split_expense_by_funding_source(row)
                paid_from = f"Savings goal: {goal}" if income_part <= 0 else f"Income and savings goal: {goal}"
            else:
                paid_from = "Income"

        output_rows.append({
            "Date": row["expense_date"],
            "Month": (row["expense_date"] or "")[:7],
            "Type": row["type"],
            "Category": (row["category"] or "").replace("_", " "),
            "Need or Want": _need_or_want(row["category"]) if is_expense else "",
            "Amount (RM)": round(row["amount"] or 0, 2),
            "Paid From": paid_from,
            "Description": row["description"] or ""
        })

    return _csv_bytes(
        ["Date", "Month", "Type", "Category", "Need or Want", "Amount (RM)", "Paid From", "Description"],
        output_rows
    )


def _build_monthly_summary_csv(user_id):

    # One row per month: money in, money out (split into needs, wants
    # and other), money saved to goals, what was left and the result
    # of that month's Monthly Analysis
    connection = get_connection()
    cursor = connection.cursor()

    cursor.execute("""
        SELECT DISTINCT substr(expense_date, 1, 7) AS month FROM expenses WHERE user_id = ?
        UNION
        SELECT DISTINCT substr(contribution_date, 1, 7) FROM savings_goal_contributions WHERE user_id = ?
        ORDER BY month ASC
    """, (user_id, user_id))

    months = [row["month"] for row in cursor.fetchall() if row["month"]]

    connection.close()

    output_rows = []

    for month in months:

        needs = wants = other = 0
        paid_from_savings = 0
        total_expenses = 0

        income = sum(
            (row["amount"] or 0)
            for row in list_expenses(user_id, month=month, expense_type="Income")
        )

        for expense in list_expenses(user_id, month=month):

            amount = expense["amount"] or 0

            total_expenses += amount
            income_part, savings_part = split_expense_by_funding_source(expense)
            paid_from_savings += savings_part

            kind = _need_or_want(expense["category"])
            if kind == "Need":
                needs += income_part
            elif kind == "Want":
                wants += income_part
            else:
                other += income_part

        saved = get_goal_contributions_saved_total(user_id, month)

        # Same as the Dashboard: income - all spending - net goal savings
        left_over = income - total_expenses - get_goal_contributions_total(user_id, month)

        assessment = get_latest_assessment(user_id, month)

        output_rows.append({
            "Month": month,
            "Income (RM)": round(income, 2),
            "Spending (RM)": round(needs + wants + other, 2),
            "Needs (RM)": round(needs, 2),
            "Wants (RM)": round(wants, 2),
            "Other (RM)": round(other, 2),
            "Saved to Goals (RM)": round(saved, 2),
            "Paid from Savings (RM)": round(paid_from_savings, 2),
            "Left Over (RM)": round(left_over, 2),
            "Spending Behaviour": assessment["spending_behaviour"] if assessment else "Not analysed"
        })

    return _csv_bytes(
        [
            "Month", "Income (RM)", "Spending (RM)", "Needs (RM)", "Wants (RM)", "Other (RM)",
            "Saved to Goals (RM)", "Paid from Savings (RM)", "Left Over (RM)", "Spending Behaviour"
        ],
        output_rows
    )


def _build_financial_analysis_csv(user_id):

    connection = get_connection()
    cursor = connection.cursor()

    cursor.execute("""
        SELECT
            p.created_at, p.spending_behaviour,
            p.Healthy_probability, p.Moderate_probability, p.Unhealthy_probability,
            f.month AS analysed_month, f.Income, f.Desired_Savings, f.Rent,
            f.Groceries, f.Transport, f.Utilities, f.Entertainment, f.Eating_Out,
            f.Miscellaneous, f.Healthcare, f.Education, f.Insurance, f.Loan_Repayment
        FROM predictions p
        JOIN financial_data f ON f.financial_id = p.financial_id
        WHERE p.user_id = ?
          AND (
            f.month IS NULL
            OR p.prediction_id = (
                SELECT MAX(p2.prediction_id)
                FROM predictions p2
                JOIN financial_data f2 ON f2.financial_id = p2.financial_id
                WHERE p2.user_id = p.user_id AND f2.month = f.month
            )
          )
        ORDER BY p.prediction_id ASC
    """, (user_id,))

    rows = [dict(row) for row in cursor.fetchall()]

    connection.close()

    output_rows = []

    for row in rows:

        try:
            profile = compute_financial_profile(row)
        except (ValueError, KeyError, TypeError):
            # A row with no/zero/malformed income can't be re-profiled
            # (division by zero or a bad type) - skip it rather than
            # fail the whole export over one historical row.
            continue

        output_rows.append({
            "Month": row["analysed_month"] or (row["created_at"] or "")[:7],
            "Spending Behaviour": row["spending_behaviour"],
            "Savings Rate (%)": round(profile["Savings_Rate"] * 100, 2),
            "Expense Ratio (%)": round(profile["Expense_Ratio"] * 100, 2),
            "Essential Spending Ratio (%)": round(profile["Essential_Spending_Ratio"] * 100, 2),
            "Healthy Probability (%)": round((row["Healthy_probability"] or 0) * 100, 2),
            "Moderate Probability (%)": round((row["Moderate_probability"] or 0) * 100, 2),
            "Unhealthy Probability (%)": round((row["Unhealthy_probability"] or 0) * 100, 2)
        })

    return _csv_bytes(
        [
            "Month", "Spending Behaviour", "Savings Rate (%)", "Expense Ratio (%)",
            "Essential Spending Ratio (%)", "Healthy Probability (%)",
            "Moderate Probability (%)", "Unhealthy Probability (%)"
        ],
        output_rows
    )


def _build_recommendations_csv(user_id):

    connection = get_connection()
    cursor = connection.cursor()

    cursor.execute("""
        SELECT f.month AS analysed_month, p.created_at, p.spending_behaviour,
               r.recommendation
        FROM recommendations r
        JOIN predictions p ON p.prediction_id = r.prediction_id
        JOIN financial_data f ON f.financial_id = p.financial_id
        WHERE p.user_id = ?
          AND (
            f.month IS NULL
            OR p.prediction_id = (
                SELECT MAX(p2.prediction_id)
                FROM predictions p2
                JOIN financial_data f2 ON f2.financial_id = p2.financial_id
                WHERE p2.user_id = p.user_id AND f2.month = f.month
            )
          )
        ORDER BY p.prediction_id ASC, r.recommendation_id ASC
    """, (user_id,))

    rows = [dict(row) for row in cursor.fetchall()]

    connection.close()

    return _csv_bytes(
        ["Month", "Spending Behaviour", "Recommendation"],
        [
            {
                "Month": row["analysed_month"] or (row["created_at"] or "")[:7],
                "Spending Behaviour": row["spending_behaviour"],
                "Recommendation": row["recommendation"]
            }
            for row in rows
        ]
    )


def _build_budgets_csv(user_id):

    connection = get_connection()
    cursor = connection.cursor()

    cursor.execute("""
        SELECT DISTINCT month FROM budgets WHERE user_id = ? ORDER BY month ASC
    """, (user_id,))

    months = [row["month"] for row in cursor.fetchall()]

    connection.close()

    output_rows = []

    for month in months:

        budget_amounts = get_budgets(user_id, month)
        expenses = list_expenses(user_id, month=month)

        actual_totals = {}

        for expense in expenses:

            income_funded_amount, _ = split_expense_by_funding_source(expense)

            actual_totals[expense["category"]] = (
                actual_totals.get(expense["category"], 0) + income_funded_amount
            )

        for category in sorted(budget_amounts):

            budget_amount = budget_amounts[category]
            actual_amount = actual_totals.get(category, 0)

            if actual_amount > budget_amount:
                status = "Over Budget"
            elif actual_amount >= budget_amount * 0.8:
                status = "Approaching Limit"
            else:
                status = "Within Budget"

            output_rows.append({
                "Month": month,
                "Category": category.replace("_", " "),
                "Budget (RM)": budget_amount,
                "Spent (RM)": round(actual_amount, 2),
                "Status": status
            })

    return _csv_bytes(
        ["Month", "Category", "Budget (RM)", "Spent (RM)", "Status"],
        output_rows
    )


def _build_savings_goals_csv(user_id):

    goals = get_savings_goals(user_id)

    return _csv_bytes(
        [
            "Goal", "Target Amount (RM)", "Saved Amount (RM)", "Target Date",
            "Monthly Contribution (RM)", "Linked Category", "Status"
        ],
        [
            {
                "Goal": goal["name"],
                "Target Amount (RM)": goal["target_amount"],
                "Saved Amount (RM)": round(goal["saved_amount"], 2),
                "Target Date": goal["target_date"] or "",
                "Monthly Contribution (RM)": goal["monthly_contribution"] or 0,
                "Linked Category": (goal["linked_category"] or "").replace("_", " "),
                "Status": goal["status"]
            }
            for goal in goals
        ]
    )


def _build_savings_goal_contributions_csv(user_id):

    connection = get_connection()
    cursor = connection.cursor()

    cursor.execute("""
        SELECT g.name AS goal_name, c.amount, c.contribution_date, c.type, c.note
        FROM savings_goal_contributions c
        JOIN savings_goals g ON g.goal_id = c.goal_id
        WHERE c.user_id = ?
        ORDER BY c.contribution_date ASC, c.contribution_id ASC
    """, (user_id,))

    rows = [dict(row) for row in cursor.fetchall()]

    connection.close()

    return _csv_bytes(
        ["Date", "Goal", "Amount (RM)", "Type", "Note"],
        [
            {
                "Date": row["contribution_date"],
                "Goal": row["goal_name"],
                "Amount (RM)": row["amount"],
                "Type": row["type"],
                "Note": row["note"] or ""
            }
            for row in rows
        ]
    )


# Each data group maps to one or more (filename, builder) pairs -
# Savings Goals is the only group that spans two files, since goal
# summaries and the contribution log have unrelated columns.
_GROUP_FILES = {
    "transactions": [("Transactions", _build_transactions_csv)],
    "monthly_summary": [("Monthly Summary", _build_monthly_summary_csv)],
    "financial_analysis": [("financial_analysis", _build_financial_analysis_csv)],
    "recommendations": [("recommendations", _build_recommendations_csv)],
    "budgets": [("budgets", _build_budgets_csv)],
    "savings_goals": [
        ("savings_goals", _build_savings_goals_csv),
        ("savings_goal_contributions", _build_savings_goal_contributions_csv)
    ]
}


MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]


def _period_label(month_list):
    """ "Jun 2026 to Nov 2026", "Nov 2026" for one month, or "All Months". """

    if not month_list:
        return "All Months"

    def label(month):
        year, number = month.split("-")
        return f"{MONTH_SHORT[int(number) - 1]} {year}"

    first, last = min(month_list), max(month_list)

    return label(first) if first == last else f"{label(first)} to {label(last)}"


# Keeps only the rows in the chosen period - by the file's "Date" or
# "Month" column. Files without either (the savings goals list) are
# left as they are.
def _filter_csv_to_months(csv_text, month_list):

    if month_list is None:
        return csv_text

    # The builders return UTF-8 bytes (with a BOM so Excel reads it right)
    was_bytes = isinstance(csv_text, bytes)
    if was_bytes:
        csv_text = csv_text.decode("utf-8")

    has_bom = csv_text.startswith("\ufeff")
    rows = list(csv.reader(io.StringIO(csv_text.lstrip("\ufeff"))))

    if not rows:
        return csv_text.encode("utf-8") if was_bytes else csv_text

    header = rows[0]
    column = next((header.index(name) for name in ("Date", "Month") if name in header), None)

    if column is None:
        return csv_text.encode("utf-8") if was_bytes else csv_text

    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow(header)

    for row in rows[1:]:
        if len(row) > column and row[column][:7] in month_list:
            writer.writerow(row)

    result = ("\ufeff" if has_bom else "") + output.getvalue()

    return result.encode("utf-8") if was_bytes else result


@export_bp.route("/export/data", methods=["GET"])
def export_data():

    user_id = request.args.get("user_id", type=int)

    if not user_id:
        return jsonify({"error": "user_id is required."}), 400

    groups = [group for group in request.args.get("groups", "").split(",") if group]

    invalid_groups = [group for group in groups if group not in VALID_GROUPS]

    if invalid_groups:
        return jsonify({"error": f"Unknown data group(s): {', '.join(invalid_groups)}"}), 400

    if not groups:
        return jsonify({"error": "Select at least one data group to export."}), 400

    # Optional period, the same choices as the PDF report (This Month /
    # Last 3 / Last 6 / Custom). Without one, every record is exported.
    from_month = request.args.get("from_month")
    to_month = request.args.get("to_month")
    months = request.args.get("months", type=int)

    month_list = None

    try:
        if from_month and to_month:
            month_list = set(_custom_month_range(from_month, to_month))
        elif months:
            month_list = set(_month_range(max(1, min(months, 24))))
    except ValueError:
        return jsonify({"error": "from_month and to_month must be in YYYY-MM format."}), 400

    # The period in every file name, e.g. "Transactions Jun 2026 to Nov 2026.csv"
    period_label = _period_label(month_list)

    try:

        buffer = io.BytesIO()

        with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as zip_file:

            for group in groups:
                for base_name, builder in _GROUP_FILES[group]:

                    filename = f"{base_name} {period_label}.csv" if base_name[0].isupper() else f"{base_name}.csv"

                    try:
                        zip_file.writestr(filename, _filter_csv_to_months(builder(user_id), month_list))

                    except Exception:
                        # One group's data shouldn't be able to sink the
                        # whole export - write a short note in its place
                        # and keep going, so the other selected files
                        # still download successfully.
                        traceback.print_exc()
                        zip_file.writestr(
                            filename.replace(".csv", "_error.txt"),
                            f"Could not generate {filename} - please try again "
                            "or contact support if this keeps happening.\n"
                        )

        buffer.seek(0)

        return send_file(
            buffer,
            mimetype="application/zip",
            as_attachment=True,
            download_name=f"Finlytics Data {period_label}.zip"
        )

    except Exception as error:

        traceback.print_exc()

        return jsonify({"error": f"Export failed: {error}"}), 500
