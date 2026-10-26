# ==========================================================
# feature_set_e.py
# Quick Analysis with Feature Set E (comparison model)
# ==========================================================
# Feature Set E is Feature Set C with ALL expense columns:
# Healthcare, Education, Insurance, Loan_Repayment and
# Miscellaneous are added to essential and total spending.
#
# It is a separate comparison model: the full notebook pipeline run
# with Feature Set E, saved in models_copy/ with the same file names
# as the main Feature Set C model in models/. The main app keeps
# using Feature Set C - this module is only used by the Quick
# Analysis (Feature Set E) page, and its results are not saved to
# the user's history.

import os

import joblib
import numpy as np
import pandas as pd
import torch

from preprocessing import compute_financial_profile
from shap_utils import ExactShapExplainer
from recommendation import (
    generate_recommendations,
    get_top_shap_feature,
    format_percent,
    format_reference
)


BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

MODEL_DIR = os.path.join(BASE_DIR, "models_copy")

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

    total_all = (
        essential_all +
        profile["Entertainment"] +
        profile["Eating_Out"] +
        profile["Miscellaneous"]
    )

    profile.update({
        "Healthcare": healthcare,
        "Education": education,
        "Insurance": insurance,
        "Loan_Repayment": loan_repayment,
        "Essential_Spending_All": essential_all,
        "Total_Expenses_All": total_all,
        "Expense_Ratio_All": total_all / income,
        "Essential_Spending_Ratio_All": essential_all / income,
        "Commitment_Ratio": (insurance + loan_repayment) / income
    })

    return profile


# ==========================================================
# Commitments recommendation
# ==========================================================
# Only Feature Set E sees loans and insurance, so it adds one
# recommendation about them when needs-plus-commitments is above
# the dataset's typical range (Q25-Q75 of the training data).

def _essential_all_reference(loaded):

    if "essential_all_reference" in loaded:
        return loaded["essential_all_reference"]

    reference = loaded["reference"].get("Essential_Spending_Ratio_All")

    if reference is None and os.path.exists(DATASET_PATH):

        # Same 80/20 split as the notebook, so only training rows are used
        from sklearn.model_selection import train_test_split

        df = pd.read_csv(DATASET_PATH)

        essential_all = (
            df["Rent"] + df["Groceries"] + df["Transport"] + df["Utilities"] +
            df["Healthcare"] + df["Education"] + df["Insurance"] + df["Loan_Repayment"]
        ) / df["Income"]

        train_values, _ = train_test_split(essential_all, test_size=0.2, random_state=42)

        reference = {
            "q25": float(train_values.quantile(0.25)),
            "median": float(train_values.quantile(0.50)),
            "q75": float(train_values.quantile(0.75))
        }

    loaded["essential_all_reference"] = reference

    return reference


def _commitment_recommendation(profile, loaded):

    reference = _essential_all_reference(loaded)

    if not reference:
        return None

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

    commitment_text = _commitment_recommendation(profile, loaded)

    if commitment_text:
        if top_feature == "Essential_Spending_Ratio_All":
            strongest = " This was the strongest factor in your classification."
            recommendations = [text.replace(strongest, "") for text in recommendations]
            recommendations.insert(0, commitment_text + strongest)
        else:
            recommendations.insert(len(recommendations) - 1, commitment_text)

    return {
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
        "recommendations": recommendations
    }
