# ==========================================================
# feature_set_e.py
# Quick Analysis with Feature Set E (comparison model)
# ==========================================================
# Feature Set E is Feature Set C with the other expense columns:
# Healthcare, Education, Insurance and Loan_Repayment are added to
# essential and total spending. Miscellaneous is not part of the model
# (same as the notebook) - it only counts towards the total shown.
#
# It is a separate comparison model: the full notebook pipeline run
# with Feature Set E, saved in models_copy/ with the same file names
# as the main Feature Set C model in models/. The main app keeps
# using Feature Set C - this module is only used by the Quick
# Analysis (Feature Set E) page, and its results are not saved to
# the user's history.

import os
import time

import joblib
import numpy as np
import pandas as pd
import torch

from preprocessing import compute_financial_profile
from shap_utils import ExactShapExplainer
from model_report import load_model_performance, log_prediction
from datetime import datetime

from recommendation import (
    determine_level,
    generate_recommendations,
    build_spending_plan,
    attach_savings_goals,
    describe_shap_explanation,
    get_top_shap_feature,
    format_percent,
    format_reference
)


BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

MODEL_DIR = os.path.join(BASE_DIR, "models_copy")

# Test scores of the Feature Set E deployed model (see model_report.py)
MODEL_PERFORMANCE = load_model_performance(os.path.join(BASE_DIR, "results_copy"))

DATASET_PATH = os.path.join(
    BASE_DIR,
    "dataset",
    "Indian Personal Finance and Spending Habits.csv"
)

E_FILES = {
    "model": "tabpfn_deploy_model.pkl",
    "feature_names": "feature_names.pkl",
    "class_names": "class_names.pkl",
    "shap_background": "shap_background.pkl",
    "recommendation_reference": "recommendation_reference.pkl"
}

# The recommendation engine prioritises advice by the Feature Set C
# feature names, so the E features are mapped onto them.
E_TO_C_DRIVER = {
    "Savings_Rate": "Savings_Rate",
    "Expense_Ratio_All": "Expense_Ratio",
    "Essential_Spending_Ratio_All": "Essential_Spending_Ratio"
}


# ==========================================================
# Load the Feature Set E model (once, on first use)
# ==========================================================
# Loaded lazily so the main app still starts normally before the
# notebook cell has created the Feature Set E files.

_loaded = None


def _load_feature_set_e():

    global _loaded

    if _loaded is not None:
        return _loaded

    missing = [
        file_name for file_name in E_FILES.values()
        if not os.path.exists(os.path.join(MODEL_DIR, file_name))
    ]

    if missing:
        raise FileNotFoundError(
            "The Feature Set E model was not found. Put the files from the "
            "notebook run with Feature Set E in the models_copy folder. "
            "Missing: " + ", ".join(missing)
        )

    feature_names = list(joblib.load(os.path.join(MODEL_DIR, E_FILES["feature_names"])))

    if "Expense_Ratio_All" not in feature_names:
        raise FileNotFoundError(
            "The model in models_copy is not the Feature Set E model "
            f"(its features are {feature_names})."
        )

    model = joblib.load(os.path.join(MODEL_DIR, E_FILES["model"]))

    if not torch.cuda.is_available():
        model.to("cpu")

    class_names = [str(name) for name in joblib.load(os.path.join(MODEL_DIR, E_FILES["class_names"]))]
    background = joblib.load(os.path.join(MODEL_DIR, E_FILES["shap_background"]))

    _loaded = {
        "model": model,
        "feature_names": feature_names,
        "class_names": class_names,
        "reference": joblib.load(os.path.join(MODEL_DIR, E_FILES["recommendation_reference"])),
        "explainer": ExactShapExplainer(model.predict_proba, background)
    }

    return _loaded


# ==========================================================
# Financial Profile for Feature Set E
# ==========================================================

def compute_financial_profile_e(data):

    profile = compute_financial_profile(data)

    income = profile["Income"]

    healthcare = float(data.get("Healthcare", 0) or 0)
    education = float(data.get("Education", 0) or 0)
    insurance = float(data.get("Insurance", 0) or 0)
    loan_repayment = float(data.get("Loan_Repayment", 0) or 0)

    essential_all = (
        profile["Essential_Spending"] +
        healthcare +
        education +
        insurance +
        loan_repayment
    )

    # Same as the notebook's Expense_Ratio_All: needs, commitments and
    # wants, without Miscellaneous
    model_expenses_all = (
        essential_all +
        profile["Entertainment"] +
        profile["Eating_Out"]
    )

    total_all = model_expenses_all + profile["Miscellaneous"]

    profile.update({
        "Healthcare": healthcare,
        "Education": education,
        "Insurance": insurance,
        "Loan_Repayment": loan_repayment,
        "Essential_Spending_All": essential_all,
        "Total_Expenses_All": total_all,
        "Expense_Ratio_All": model_expenses_all / income,
        "Essential_Spending_Ratio_All": essential_all / income,
        "Commitment_Ratio": (insurance + loan_repayment) / income
    })

    return profile


# ==========================================================
# Dataset reference ranges for Feature Set E
# ==========================================================
# Q25-Q75 of the training data (same 80/20 split as the notebook)
# for the two E ratios and for each extra category. Education and
# Loan_Repayment use only people who pay them (20% and 60% of the
# dataset pay nothing), so RM0 doesn't drag the typical range down.

EXTRA_CATEGORIES = ["Healthcare", "Education", "Insurance", "Loan_Repayment", "Miscellaneous"]

PAYERS_ONLY = ["Education", "Loan_Repayment"]


def _dataset_references(loaded):

    if "dataset_references" in loaded:
        return loaded["dataset_references"]

    from sklearn.model_selection import train_test_split

    df = pd.read_csv(DATASET_PATH)
    train_df, _ = train_test_split(df, test_size=0.2, random_state=42)

    essential = train_df["Rent"] + train_df["Groceries"] + train_df["Transport"] + train_df["Utilities"]
    commitments = train_df["Healthcare"] + train_df["Education"] + train_df["Insurance"] + train_df["Loan_Repayment"]
    lifestyle = train_df["Entertainment"] + train_df["Eating_Out"]

    ratios = {
        "Essential_Spending_Ratio_All": (essential + commitments) / train_df["Income"],
        "Expense_Ratio_All": (essential + commitments + lifestyle) / train_df["Income"]
    }

    for category in EXTRA_CATEGORIES:
        amounts = train_df[category]
        if category in PAYERS_ONLY:
            amounts = amounts[amounts > 0]
        ratios[f"{category}_Ratio"] = amounts / train_df.loc[amounts.index, "Income"]

    references = {}

    for feature, values in ratios.items():
        references[feature] = loaded["reference"].get(feature) or {
            "q25": float(values.quantile(0.25)),
            "median": float(values.quantile(0.50)),
            "q75": float(values.quantile(0.75))
        }

    loaded["dataset_references"] = references

    return references


def _level(value, reference):

    if value < reference["q25"]:
        return "Low"

    if value > reference["q75"]:
        return "High"

    return "Typical"


# ==========================================================
# Extra categories in the spending plan
# ==========================================================
# Each extra category is compared with its own dataset range. They
# are needs or fixed commitments, so a high one is flagged for review
# only - never given a suggested cut. Miscellaneous is discretionary.

def _extra_category_items(profile, references):

    items = []

    for category in EXTRA_CATEGORIES:

        amount = profile[category]

        if amount <= 0:
            continue

        percent_of_income = amount / profile["Income"]
        reference = references[f"{category}_Ratio"]
        level = _level(percent_of_income, reference)

        items.append({
            "category": category,
            "amount": amount,
            "percent_of_income": percent_of_income,
            "status": "Review" if level == "High" else "Maintain",
            "level": level,
            "is_essential": category != "Miscellaneous",
            "has_reference_range": True,
            "reference_range": {"q25": reference["q25"], "q75": reference["q75"]},
            "suggested_amount": amount,
            "redirected_amount": 0,
            "linked_goal": None
        })

    return items


# ==========================================================
# Commitments recommendation
# ==========================================================
# Only Feature Set E sees loans and insurance, so it adds one
# recommendation about them when needs-plus-commitments is above
# the dataset's typical range.

def _commitment_recommendation(profile, references):

    reference = references["Essential_Spending_Ratio_All"]

    ratio = profile["Essential_Spending_Ratio_All"]

    if ratio <= reference["q75"]:
        return None

    return (
        f"Your needs and fixed commitments (including loan repayments, "
        f"insurance, healthcare and education) take up {format_percent(ratio)} "
        f"of your income - above {format_reference(reference)}. Fixed "
        f"commitments of {format_percent(profile['Commitment_Ratio'])} of "
        f"income leave less room for saving; consider reviewing loan or "
        f"insurance arrangements where possible."
    )


# ==========================================================
# Run the Feature Set E prediction
# ==========================================================

def run_prediction_pipeline_e(data):

    start_time = time.perf_counter()

    loaded = _load_feature_set_e()

    profile = compute_financial_profile_e(data)

    model_input = np.array(
        [[profile[feature] for feature in loaded["feature_names"]]],
        dtype=np.float32
    )

    probabilities = loaded["model"].predict_proba(model_input)[0]

    probability_result = {
        class_name: float(probabilities[i])
        for i, class_name in enumerate(loaded["class_names"])
    }

    predicted_class = max(probability_result, key=probability_result.get)

    # SHAP values for the predicted class
    shap_array = np.asarray(loaded["explainer"](model_input).values)

    if shap_array.ndim == 3:
        user_shap_values = shap_array[0, :, loaded["class_names"].index(predicted_class)]
    else:
        user_shap_values = shap_array.reshape(-1)

    shap_explanation = {
        feature: float(user_shap_values[i])
        for i, feature in enumerate(loaded["feature_names"])
    }

    top_feature = get_top_shap_feature(shap_explanation)

    # Same recommendation engine as Feature Set C, prioritised by the
    # matching C feature, plus the commitments check
    recommendations = generate_recommendations(
        predicted_class,
        profile,
        {E_TO_C_DRIVER.get(feature, feature): value for feature, value in shap_explanation.items()}
    )

    references = _dataset_references(loaded)

    commitment_text = _commitment_recommendation(profile, references)

    if commitment_text:
        if top_feature == "Essential_Spending_Ratio_All":
            strongest = " This was the strongest factor in your classification."
            recommendations = [text.replace(strongest, "") for text in recommendations]
            recommendations.insert(0, commitment_text + strongest)
        else:
            recommendations.insert(len(recommendations) - 1, commitment_text)

    # Spending plan: the six dataset categories as usual, plus the
    # extra Feature Set E categories with their own dataset ranges
    spending_plan = build_spending_plan(profile, [])
    spending_plan["categories"] = (
        attach_savings_goals(spending_plan["categories"], []) +
        _extra_category_items(profile, references)
    )

    # The extra categories stay unchanged in the plan, so add them to
    # the projected ratios to match Expense_Ratio_All and
    # Essential_Spending_Ratio_All
    commitments = (
        profile["Healthcare"] + profile["Education"] +
        profile["Insurance"] + profile["Loan_Repayment"]
    )
    income = profile["Income"]

    spending_plan["projected"]["expense_ratio"] += commitments / income
    spending_plan["projected"]["essential_spending_ratio"] += commitments / income

    # Feature levels under the matching Feature Set C names, which is
    # what the recommendation cards read
    levels = {
        "Savings_Rate": determine_level("Savings_Rate", profile["Savings_Rate"]),
        "Expense_Ratio": _level(profile["Expense_Ratio_All"], references["Expense_Ratio_All"]),
        "Essential_Spending_Ratio": _level(profile["Essential_Spending_Ratio_All"], references["Essential_Spending_Ratio_All"])
    }

    response = {
        "success": True,
        "feature_set": "E",
        "spending_behaviour": predicted_class,
        "probabilities": probability_result,
        "features": {
            "Income": profile["Income"],
            "Desired_Savings": profile["Desired_Savings"],
            "Savings_Rate": profile["Savings_Rate"],
            "Expense_Ratio_All": profile["Expense_Ratio_All"],
            "Essential_Spending_Ratio_All": profile["Essential_Spending_Ratio_All"],
            "Commitment_Ratio": profile["Commitment_Ratio"],
            "Lifestyle_Ratio": profile["Lifestyle_Ratio"],
            "Total_Expenses_All": profile["Total_Expenses_All"]
        },
        "shap_explanation": shap_explanation,
        "top_shap_feature": top_feature,
        "feature_levels": levels,
        "explanation_text": describe_shap_explanation(shap_explanation, predicted_class),
        "spending_plan": spending_plan,
        "recommendations": recommendations,
        "savings_goals": [],
        "created_at": datetime.now().isoformat(),
        "model_performance": MODEL_PERFORMANCE
    }

    log_prediction(
        "E",
        response,
        dict(zip(loaded["feature_names"], model_input.reshape(-1).tolist())),
        MODEL_PERFORMANCE,
        time.perf_counter() - start_time
    )

    return response
