# ==========================================================
# history.py
# Financial / AI Assessment History
# ==========================================================

import json
import os

from flask import Blueprint, request, jsonify

from database import (
    get_miscellaneous_breakdown_for_ml,
    get_assessment_history,
    get_assessment_detail,
    get_prediction_id_for_month,
    get_savings_goals,
    get_savings_funded_totals_by_category,
    get_monthly_trends,
    get_latest_assessment,
    get_savings_goal
)
from preprocessing import compute_financial_profile
from shap_utils import WATERFALL_FEATURE_NAMES, shap_waterfall_png, waterfall_display_values
from recommendation import (
    recommendation_reference,
    build_spending_plan,
    attach_savings_goals,
    describe_shap_explanation,
    get_top_shap_feature,
    feature_levels,
    feature_ranges
)


history_bp = Blueprint("history", __name__)


@history_bp.route("/financial-history", methods=["GET"])
def financial_history():

    user_id = request.args.get("user_id", type=int)

    if not user_id:
        return jsonify({"error": "user_id is required."}), 400

    month = request.args.get("month")

    history = get_assessment_history(user_id, month=month)

    return jsonify({
        "success": True,
        "history": history
    })


# ==========================================================
# Monthly Trends (Income vs Expenses, Savings, Spending by Category)
# ==========================================================
# Built from real expense/income data over time, independent of whether an AI Spending Analysis
# was ever run for those months.

@history_bp.route("/financial-trends", methods=["GET"])
def financial_trends():

    user_id = request.args.get("user_id", type=int)

    if not user_id:
        return jsonify({"error": "user_id is required."}), 400

    months = request.args.get("months", default=6, type=int)
    months = max(1, min(months, 24))

    trends = get_monthly_trends(user_id, months=months)

    return jsonify({
        "success": True,
        "monthly_summary": trends["monthly_summary"],
        "category_totals": trends["category_totals"]
    })


# ==========================================================
# Progress Over Time (Dashboard "Your Progress" section)
# ==========================================================
# For each month: the savings rate the analysis would use (savings target, capped at what was left
# after spending, divided by income) and the result of the Monthly Analysis run for that month, if
# any.

_RESULTS_DIR = os.path.join(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
    "results"
)

# Older notebook runs saved the file as 01_clustered_dataset.csv
CLUSTERED_DATASET_PATH = next(
    (
        path for path in (
            os.path.join(_RESULTS_DIR, "01_preprocessed_dataset.csv"),
            os.path.join(_RESULTS_DIR, "01_clustered_dataset.csv")
        )
        if os.path.exists(path)
    ),
    os.path.join(_RESULTS_DIR, "01_preprocessed_dataset.csv")
)

# Used only if the notebook's results file is missing
DEFAULT_HEALTHY_RANGE = {"q25": 0.130, "q75": 0.165}

_healthy_range = None


def healthy_savings_range():

    global _healthy_range

    if _healthy_range is not None:
        return _healthy_range

    try:
        import pandas as pd

        labelled = pd.read_csv(
            CLUSTERED_DATASET_PATH,
            usecols=["Savings_Rate", "Spending_Behaviour", "Split"]
        )
        healthy = labelled.loc[
            (labelled["Split"] == "Train") & (labelled["Spending_Behaviour"] == "Healthy"),
            "Savings_Rate"
        ]
        _healthy_range = {
            "q25": float(healthy.quantile(0.25)),
            "q75": float(healthy.quantile(0.75))
        }
    except Exception:
        _healthy_range = DEFAULT_HEALTHY_RANGE

    return _healthy_range


@history_bp.route("/financial-progress", methods=["GET"])
def financial_progress():

    user_id = request.args.get("user_id", type=int)

    if not user_id:
        return jsonify({"error": "user_id is required."}), 400

    months = request.args.get("months", default=6, type=int)
    months = max(1, min(months, 24))

    current_target = get_savings_goal(user_id) or 0

    progress = []

    for entry in get_monthly_trends(user_id, months=months)["monthly_summary"]:

        assessment = get_latest_assessment(user_id, entry["month"])

        income = entry["income"] or 0
        spending = entry["total_expenses"] or 0

        # The target saved with that month's analysis, or today's target for months that were
        # never analysed.
        target = (
            assessment["Desired_Savings"]
            if assessment and assessment.get("Desired_Savings") is not None
            else current_target
        )

        savings_rate = (
            min(target, max(income - spending, 0)) / income
            if income > 0 else None
        )

        progress.append({
            "month": entry["month"],
            "income": income,
            "spending": spending,
            "savings_rate": savings_rate,
            "spending_behaviour": assessment["spending_behaviour"] if assessment else None
        })

    return jsonify({
        "success": True,
        "months": progress,
        "healthy_range": healthy_savings_range()
    })


# ==========================================================
# Rebuild The Recommendations View For One Past Assessment
# ==========================================================
# Shared by the "view one past assessment" route and "load whatever was analysed for this month"
# route below.

# The categories behind "Other spending" for a saved Monthly Analysis (with each one's Essential /
# Discretionary type), so the plan treats them the same as the live page.
_COMMITMENT_NAMES = {"healthcare", "education", "insurance", "loan_repayment", "loan repayment"}


def _other_spending_breakdown(user_id, detail, profile):

    month = detail["analysed_month"]
    if not month:
        return None

    parts = [
        entry for entry in get_miscellaneous_breakdown_for_ml(user_id, month)
        if entry["category"].strip().lower() not in _COMMITMENT_NAMES
    ]
    if abs(sum(entry["amount"] for entry in parts) - (profile.get("Miscellaneous") or 0)) > 0.01:
        return None

    return parts


def _build_assessment_payload(user_id, detail):

    profile = compute_financial_profile({
        "Income": detail["Income"],
        "Desired_Savings": detail["Desired_Savings"],
        "Rent": detail["Rent"],
        "Groceries": detail["Groceries"],
        "Transport": detail["Transport"],
        "Utilities": detail["Utilities"],
        "Entertainment": detail["Entertainment"],
        "Eating_Out": detail["Eating_Out"],
        "Miscellaneous": detail["Miscellaneous"] or 0,
        "Healthcare": detail["Healthcare"] or 0,
        "Education": detail["Education"] or 0,
        "Insurance": detail["Insurance"] or 0,
        "Loan_Repayment": detail["Loan_Repayment"] or 0
    })

    # savings_goals/savings_funded_categories reflect the user's CURRENT goals, not a historical
    # snapshot (goal state was never recorded at analysis time).
    savings_goals = get_savings_goals(user_id)

    spending_plan = build_spending_plan(profile, _other_spending_breakdown(user_id, detail, profile))
    spending_plan["categories"] = attach_savings_goals(
        spending_plan["categories"], savings_goals
    )

    savings_funded_categories = (
        get_savings_funded_totals_by_category(user_id, detail["analysed_month"])
        if detail["analysed_month"] else []
    )

    shap_explanation = {
        "Savings_Rate": detail["shap_Savings_Rate"],
        "Expense_Ratio": detail["shap_Expense_Ratio"],
        "Essential_Spending_Ratio": detail["shap_Essential_Spending_Ratio"]
    }

    has_shap = all(value is not None for value in shap_explanation.values())

    explanation_text = (
        describe_shap_explanation(shap_explanation, detail["spending_behaviour"])
        if has_shap else ""
    )

    # SHAP waterfall plot redrawn from the stored SHAP values (the model isn't re-run): exact SHAP
    # values add up to the predicted probability, so the base value is that probability minus
    # their sum.
    shap_waterfall = None

    # The ratios exactly as the plot shows them (see shap_utils.py)
    plotted_ratios = waterfall_display_values([
        profile["Savings_Rate"] * 100,
        profile["Expense_Ratio"] * 100,
        profile["Essential_Spending_Ratio"] * 100
    ])

    shap_feature_values = dict(zip(
        ["Savings_Rate", "Expense_Ratio", "Essential_Spending_Ratio"],
        plotted_ratios.tolist()
    ))

    if has_shap:
        try:
            predicted_probability = detail[f"{detail['spending_behaviour']}_probability"]
            shap_waterfall = shap_waterfall_png(
                list(shap_explanation.values()),
                predicted_probability - sum(shap_explanation.values()),
                plotted_ratios,
                WATERFALL_FEATURE_NAMES
            )
        except Exception as error:
            print(f"SHAP waterfall plot not drawn: {error}", flush=True)

    return {
        "success": True,
        "prediction_id": detail["prediction_id"],
        "created_at": detail["created_at"],
        "month": detail["analysed_month"],
        "analysed_month": detail["analysed_month"],
        "spending_behaviour": detail["spending_behaviour"],
        "probabilities": {
            "Healthy": detail["Healthy_probability"],
            "Moderate": detail["Moderate_probability"],
            "Unhealthy": detail["Unhealthy_probability"]
        },
        "features": {
            "Income": profile["Income"],
            "Desired_Savings": profile["Desired_Savings"],
            "Savings_Rate": profile["Savings_Rate"],
            "Expense_Ratio": profile["Expense_Ratio"],
            "Essential_Spending_Ratio": profile["Essential_Spending_Ratio"],
            "Miscellaneous": profile["Miscellaneous"],
            "Total_Expenses": profile["Total_Expenses"]
        },
        "shap_explanation": shap_explanation if has_shap else None,
        "shap_waterfall_png": shap_waterfall,
        "shap_feature_values": shap_feature_values,
        "top_shap_feature": get_top_shap_feature(shap_explanation) if has_shap else None,
        "feature_levels": feature_levels(profile),
        "feature_ranges": feature_ranges(),
        "explanation_text": explanation_text,
        "spending_plan": spending_plan,
        # Same warning as a live analysis when spending plus the savings target is more than
        # income.
        "plan_warning": {
            "desired_savings": profile["Desired_Savings"],
            "affordable_savings": profile["Affordable_Savings"],
            "total_expenses": profile["Total_Expenses"],
            "income": profile["Income"],
            "shortfall": profile["Plan_Shortfall"]
        } if profile["Savings_Capped"] else None,
        # Saved with the analysis (older analyses don't have it)
        "stability": json.loads(detail["stability_json"]) if detail.get("stability_json") else None,
        "recommendations": detail["recommendations"],
        "savings_goals": savings_goals,
        "savings_funded_categories": savings_funded_categories
    }


# ==========================================================
# Detail For One Past Assessment
# ==========================================================
# Rebuilds the same recommendation view a live analysis produces, from the financial data and SHAP
# values recorded at the time.

@history_bp.route("/financial-history/<int:prediction_id>", methods=["GET"])
def financial_history_detail(prediction_id):

    user_id = request.args.get("user_id", type=int)

    if not user_id:
        return jsonify({"error": "user_id is required."}), 400

    detail = get_assessment_detail(user_id, prediction_id)

    if not detail:
        return jsonify({"error": "No matching record was found."}), 404

    return jsonify(_build_assessment_payload(user_id, detail))


# ==========================================================
# Whatever Was Analysed For A Given Month
# ==========================================================
# AI Analysis's month picker uses this to load an already-saved analysis the moment the user
# switches months, rather than only ever showing "Analyse My Spending"'s result for whichever
# month happened to be selected when they last clicked it.

@history_bp.route("/assessment-for-month", methods=["GET"])
def assessment_for_month():

    user_id = request.args.get("user_id", type=int)

    if not user_id:
        return jsonify({"error": "user_id is required."}), 400

    month = request.args.get("month")

    if not month:
        return jsonify({"error": "month is required."}), 400

    prediction_id = get_prediction_id_for_month(user_id, month)

    if not prediction_id:
        return jsonify({"success": True, "found": False})

    detail = get_assessment_detail(user_id, prediction_id)

    if not detail:
        return jsonify({"success": True, "found": False})

    payload = _build_assessment_payload(user_id, detail)
    payload["found"] = True

    return jsonify(payload)


# ==========================================================
# Compare Two Periods
# ==========================================================
# Financial History's "Compare Periods" card.

def _build_compare_period(user_id, month):

    prediction_id = get_prediction_id_for_month(user_id, month)

    if not prediction_id:
        return {"month": month, "found": False}

    detail = get_assessment_detail(user_id, prediction_id)

    if not detail:
        return {"month": month, "found": False}

    profile = compute_financial_profile({
        "Income": detail["Income"],
        "Desired_Savings": detail["Desired_Savings"],
        "Rent": detail["Rent"],
        "Groceries": detail["Groceries"],
        "Transport": detail["Transport"],
        "Utilities": detail["Utilities"],
        "Entertainment": detail["Entertainment"],
        "Eating_Out": detail["Eating_Out"],
        "Miscellaneous": detail["Miscellaneous"] or 0,
        "Healthcare": detail["Healthcare"] or 0,
        "Education": detail["Education"] or 0,
        "Insurance": detail["Insurance"] or 0,
        "Loan_Repayment": detail["Loan_Repayment"] or 0
    })

    income = profile["Income"]
    wants = profile["Entertainment"] + profile["Eating_Out"]

    # Unnecessary spending: each want above what's typical for this income (the dataset's Q75 for
    # entertainment, eating out and other spending), the same measure the recommendations show.
    from recommendation import commitment_references

    misc_q75 = commitment_references()["Miscellaneous"]["q75"]

    unnecessary = (
        max(profile["Entertainment"] - recommendation_reference["Entertainment_Ratio"]["q75"] * income, 0)
        + max(profile["Eating_Out"] - recommendation_reference["EatingOut_Ratio"]["q75"] * income, 0)
        + max(profile["Miscellaneous"] - misc_q75 * income, 0)
    )

    return {
        "month": month,
        "found": True,
        "income": income,
        "total_expenses": profile["Total_Expenses"],
        "savings_rate": profile["Savings_Rate"],
        "expense_ratio": profile["Expense_Ratio"],
        "essential_spending_ratio": profile["Essential_Spending_Ratio"],
        "spending_behaviour": detail["spending_behaviour"],
        "needs": profile["Essential_Spending"],
        "wants": wants,
        "other": profile["Miscellaneous"],
        # What could actually be saved (the target, capped at what was left after spending), the
        # same savings the analysis used.
        "saving": profile.get("Affordable_Savings", profile["Desired_Savings"]),
        "unnecessary_spending": unnecessary
    }


@history_bp.route("/financial-history/compare", methods=["GET"])
def financial_history_compare():

    user_id = request.args.get("user_id", type=int)

    if not user_id:
        return jsonify({"error": "user_id is required."}), 400

    month1 = request.args.get("month1")
    month2 = request.args.get("month2")

    if not month1 or not month2:
        return jsonify({"error": "month1 and month2 are required."}), 400

    return jsonify({
        "success": True,
        "period1": _build_compare_period(user_id, month1),
        "period2": _build_compare_period(user_id, month2)
    })
