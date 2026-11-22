# ==========================================================
# preprocessing.py
# Preprocess User Financial Input
# ==========================================================

import numpy as np


# ==========================================================
# Compute Financial Profile
# ==========================================================
# Raw amounts plus every ratio needed either by the model (Feature Set E) or by the recommendation
# engine.

def compute_financial_profile(data):


    # ------------------------------------------------------
    # Get user input
    # ------------------------------------------------------

    income = float(
        data["Income"]
    )

    desired_savings = float(
        data["Desired_Savings"]
    )

    rent = float(
        data["Rent"]
    )

    groceries = float(
        data["Groceries"]
    )

    transport = float(
        data["Transport"]
    )

    utilities = float(
        data["Utilities"]
    )

    entertainment = float(
        data["Entertainment"]
    )

    eating_out = float(
        data["Eating_Out"]
    )

    miscellaneous = float(
        data.get("Miscellaneous", 0) or 0
    )

    healthcare = float(data.get("Healthcare", 0) or 0)

    education = float(data.get("Education", 0) or 0)

    insurance = float(data.get("Insurance", 0) or 0)

    loan_repayment = float(data.get("Loan_Repayment", 0) or 0)


    # ------------------------------------------------------
    # Validate income
    # ------------------------------------------------------

    if income <= 0:

        raise ValueError(
            "No income has been logged for this month yet, so there's "
            "nothing to analyse. Log your income, or turn on Recurring "
            "Income in Settings so it's added automatically."
        )


    # ------------------------------------------------------
    # Essential / Lifestyle / Total spending amounts
    # ------------------------------------------------------
    # Model_Expenses uses all eleven categories of the training data (Feature Set E +
    # Miscellaneous).

    commitments = (
        healthcare +
        education +
        insurance +
        loan_repayment
    )

    essential_spending = (
        rent +
        groceries +
        transport +
        utilities +
        commitments
    )

    lifestyle_spending = (
        entertainment +
        eating_out
    )

    model_expenses = (
        essential_spending +
        lifestyle_spending +
        miscellaneous
    )

    total_expenses = model_expenses


    # ------------------------------------------------------
    # Savings the user can actually afford
    # ------------------------------------------------------
    # In the training data, savings and spending never add up to more than income - every user who
    # spends more than their income has zero savings.

    affordable_savings = min(
        desired_savings,
        max(income - total_expenses, 0)
    )

    plan_shortfall = max(desired_savings + total_expenses - income, 0)


    # ------------------------------------------------------
    # Ratios
    # ------------------------------------------------------

    savings_rate = affordable_savings / income

    # CHANGED: uses model_expenses instead of total_expenses
    expense_ratio = model_expenses / income

    essential_spending_ratio = essential_spending / income

    entertainment_ratio = entertainment / income

    eating_out_ratio = eating_out / income

    lifestyle_ratio = lifestyle_spending / income

    commitment_ratio = (insurance + loan_repayment) / income


    return {

        "Income": income,
        "Desired_Savings": desired_savings,
        "Affordable_Savings": affordable_savings,
        "Savings_Capped": affordable_savings < desired_savings,
        "Plan_Shortfall": plan_shortfall,
        "Rent": rent,
        "Groceries": groceries,
        "Transport": transport,
        "Utilities": utilities,
        "Entertainment": entertainment,
        "Eating_Out": eating_out,
        "Miscellaneous": miscellaneous,
        "Healthcare": healthcare,
        "Education": education,
        "Insurance": insurance,
        "Loan_Repayment": loan_repayment,

        "Essential_Spending": essential_spending,
        "Lifestyle_Spending": lifestyle_spending,
        "Model_Expenses": model_expenses,
        "Total_Expenses": total_expenses,

        "Savings_Rate": savings_rate,
        "Expense_Ratio": expense_ratio,
        "Essential_Spending_Ratio": essential_spending_ratio,
        "Entertainment_Ratio": entertainment_ratio,
        "EatingOut_Ratio": eating_out_ratio,
        "Lifestyle_Ratio": lifestyle_ratio,
        "Commitment_Ratio": commitment_ratio
    }


# ==========================================================
# Build Model Input
# ==========================================================
# IMPORTANT: The order must be exactly the same as Feature Set E used during model training.

def build_model_input(profile):

    return np.array(
        [[

            profile["Savings_Rate"],

            profile["Expense_Ratio"],

            profile["Essential_Spending_Ratio"]

        ]],
        dtype=np.float32
    )


# ==========================================================
# Preprocess User Data
# ==========================================================

def preprocess_user_data(data):

    profile = compute_financial_profile(data)

    return build_model_input(profile)