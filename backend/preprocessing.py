# ==========================================================
# preprocessing.py
# Preprocess User Financial Input
# ==========================================================

import numpy as np


# ==========================================================
# Compute Financial Profile
# ==========================================================
# Raw amounts plus every ratio needed either by the model
# (Feature Set C) or by the recommendation engine.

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
        data.get("Miscellaneous", 0)
    )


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
    # Model_Expenses uses the same six categories as the
    # training data, so Expense_Ratio matches Feature Set C.
    # Miscellaneous (Healthcare, Education, custom categories, ...)
    # is only added to Total_Expenses for display - see
    # database.get_expense_totals_for_ml().

    essential_spending = (
        rent +
        groceries +
        transport +
        utilities
    )

    # CHANGED: Miscellaneous removed
    lifestyle_spending = (
        entertainment +
        eating_out
    )

    # NEW: six categories used in model training
    model_expenses = (
        essential_spending +
        lifestyle_spending
    )

    # CHANGED: still includes Miscellaneous, so the displayed
    # total spending stays the same as before
    total_expenses = (
        model_expenses +
        miscellaneous
    )


    # ------------------------------------------------------
    # Ratios
    # ------------------------------------------------------

    savings_rate = desired_savings / income

    # CHANGED: uses model_expenses instead of total_expenses
    expense_ratio = model_expenses / income

    essential_spending_ratio = essential_spending / income

    entertainment_ratio = entertainment / income

    eating_out_ratio = eating_out / income

    lifestyle_ratio = lifestyle_spending / income


    return {

        "Income": income,
        "Desired_Savings": desired_savings,
        "Rent": rent,
        "Groceries": groceries,
        "Transport": transport,
        "Utilities": utilities,
        "Entertainment": entertainment,
        "Eating_Out": eating_out,
        "Miscellaneous": miscellaneous,

        "Essential_Spending": essential_spending,
        "Lifestyle_Spending": lifestyle_spending,
        "Model_Expenses": model_expenses,       # NEW
        "Total_Expenses": total_expenses,

        "Savings_Rate": savings_rate,
        "Expense_Ratio": expense_ratio,
        "Essential_Spending_Ratio": essential_spending_ratio,
        "Entertainment_Ratio": entertainment_ratio,
        "EatingOut_Ratio": eating_out_ratio,
        "Lifestyle_Ratio": lifestyle_ratio
    }


# ==========================================================
# Build Model Input
# ==========================================================
# IMPORTANT:
# The order must be exactly the same
# as Feature Set C used during model training.
#
# 1. Savings_Rate
# 2. Expense_Ratio
# 3. Essential_Spending_Ratio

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