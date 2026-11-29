# ==========================================================
# dashboard.py
# Dashboard Summary
# ==========================================================

from datetime import date

from flask import Blueprint, request, jsonify

from database import (
    get_latest_assessment,
    list_expenses,
    get_income_total,
    get_savings_goal,
    get_goal_contributions_total,
    get_goal_contributions_saved_total,
    get_savings_goals,
    split_expense_by_funding_source,
    get_monthly_totals,
    previous_month_str,
    ensure_recurring_income_for_month,
    ensure_recurring_expenses_for_month,
    get_opening_balance
)
from recommendation import get_top_shap_feature


dashboard_bp = Blueprint("dashboard", __name__)


# ==========================================================
# Dashboard Summary
# ==========================================================
# Income comes from the month's real Income transactions and desired savings from the user's saved
# savings goal.

@dashboard_bp.route("/dashboard", methods=["GET"])
def dashboard():
    user_id = request.args.get("user_id", type=int)

    if not user_id:
        return jsonify({"error": "user_id is required."}), 400

    month = request.args.get("month") or date.today().strftime("%Y-%m")
    ensure_recurring_expenses_for_month(user_id, month)
    assessment = get_latest_assessment(user_id, month)
    expenses = list_expenses(user_id, month=month)
    total_expenses = sum(expense["amount"] for expense in expenses)
    category_totals = {}
    income_funded_category_totals = {}
    savings_funded_by_goal = {}
    income_funded_expenses = 0
    savings_funded_expenses = 0

    for expense in expenses:
        category_totals[expense["category"]] = (
            category_totals.get(expense["category"], 0) + expense["amount"]
        )

        income_funded_amount, savings_funded_amount = split_expense_by_funding_source(expense)
        income_funded_expenses += income_funded_amount
        savings_funded_expenses += savings_funded_amount

        if income_funded_amount > 0:
            income_funded_category_totals[expense["category"]] = (
                income_funded_category_totals.get(expense["category"], 0) + income_funded_amount
            )

        if savings_funded_amount > 0:
            goal_id = expense["funded_by_goal_id"]
            savings_funded_by_goal[goal_id] = (
                savings_funded_by_goal.get(goal_id, 0) + savings_funded_amount
            )

    ensure_recurring_income_for_month(user_id, month)
    income = get_income_total(user_id, month)
    desired_savings = get_savings_goal(user_id)
    goal_contributions = get_goal_contributions_total(user_id, month)
    saved_to_goals = get_goal_contributions_saved_total(user_id, month)
    remaining = income - total_expenses - goal_contributions

    # Opening Balance is everything carried in from before this month.
    opening_balance = get_opening_balance(user_id, month)
    closing_balance = opening_balance + remaining
    savings_rate = (desired_savings / income) if income else 0

    # Month-over-month trend percentages for the Dashboard's stat cards, plus how many
    # transactions made up each current-month figure.
    previous_month = previous_month_str(month)
    current_totals = get_monthly_totals(user_id, month)
    previous_totals = get_monthly_totals(user_id, previous_month)
    previous_goal_contributions = get_goal_contributions_total(user_id, previous_month)
    previous_remaining = (
        previous_totals["income"] - previous_totals["total_expenses"] - previous_goal_contributions
    )

    # Last month's spending per category, for the Spending Insights card (biggest changes).
    previous_category_totals = {}
    for expense in list_expenses(user_id, month=previous_month):
        previous_category_totals[expense["category"]] = (
            previous_category_totals.get(expense["category"], 0) + expense["amount"]
        )

    def change_percent(current, previous):
        if not previous:
            return None
        return ((current - previous) / previous) * 100

    trends = {
        "income": change_percent(income, previous_totals["income"]),
        "total_expenses": change_percent(total_expenses, previous_totals["total_expenses"]),
        "saved_to_goals": change_percent(saved_to_goals, previous_totals["saved_to_goals"]),
        "remaining": change_percent(remaining, previous_remaining)
    }

    transaction_counts = {
        "income": current_totals["income_count"],
        "expenses": current_totals["expense_count"],
        "saved_to_goals": current_totals["saved_count"]
    }

    # Just the strongest SHAP factor's name, not the full multi-sentence explanation.
    ai_top_shap_feature = None

    if assessment and assessment.get("shap_Expense_Ratio") is not None:
        ai_top_shap_feature = get_top_shap_feature({
            "Savings_Rate": assessment["shap_Savings_Rate"],
            "Expense_Ratio": assessment["shap_Expense_Ratio"],
            "Essential_Spending_Ratio": assessment["shap_Essential_Spending_Ratio"]
        })

    return jsonify({
        "success": True,
        "month": month,
        "income": income,
        "desired_savings": desired_savings,
        "total_expenses": total_expenses,
        "income_funded_expenses": income_funded_expenses,
        "savings_funded_expenses": savings_funded_expenses,
        "goal_contributions": goal_contributions,
        "saved_to_goals": saved_to_goals,
        "remaining": remaining,
        # Money carried in from all earlier months that is not in a savings goal (the opening
        # balance).
        "previous_month": previous_month,
        "carried_over_balance": max(opening_balance, 0),
        "opening_balance": opening_balance,
        "closing_balance": closing_balance,
        "savings_rate": savings_rate,
        "trends": trends,
        "transaction_counts": transaction_counts,
        "category_totals": category_totals,
        "previous_category_totals": previous_category_totals,
        "income_funded_category_totals": income_funded_category_totals,
        "savings_funded_by_goal": savings_funded_by_goal,
        "recent_expenses": expenses[:5],
        "ai_insight": assessment,
        "ai_top_shap_feature": ai_top_shap_feature,
        "savings_goals": get_savings_goals(user_id)
    })