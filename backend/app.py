# ==========================================================
# app.py
# Flask Backend for Personal Finance Management System
# ==========================================================

from flask import Flask, request, jsonify
from flask_cors import CORS

import os
import joblib
import numpy as np
import time
import torch
from datetime import date, datetime

from auth_guard import verified_email_required
from preprocessing import compute_financial_profile, build_model_input
from shap_utils import ExactShapExplainer
from model_report import load_model_performance, log_prediction, measure_test_performance, live_check, user_case_check
from recommendation import (
    generate_recommendations,
    build_spending_plan,
    attach_savings_goals,
    describe_shap_explanation,
    get_top_shap_feature,
    feature_levels
)
from database import (
    save_prediction,
    create_tables,
    get_income_total,
    get_expense_totals_for_ml,
    get_miscellaneous_breakdown_for_ml,
    get_savings_funded_totals_by_category,
    get_savings_goal,
    get_savings_goals,
    ensure_recurring_income_for_month
)

from auth import auth_bp
from expenses import expenses_bp
from dashboard import dashboard_bp
from onboarding import onboarding_bp
from budgets import budgets_bp
from checkins import checkins_bp
from password_reset import password_reset_bp
from email_verification import email_verification_bp
from history import history_bp
from settings import settings_bp
from categories import categories_bp
from savings_goals import savings_goals_bp
from notifications import notifications_bp
from export import export_bp
from report import report_bp


# ==========================================================
# Flask Application
# ==========================================================

app = Flask(__name__)

CORS(app)

create_tables()

app.register_blueprint(auth_bp)
app.register_blueprint(expenses_bp)
app.register_blueprint(dashboard_bp)
app.register_blueprint(onboarding_bp)
app.register_blueprint(budgets_bp)
app.register_blueprint(checkins_bp)
app.register_blueprint(password_reset_bp)
app.register_blueprint(email_verification_bp)
app.register_blueprint(history_bp)
app.register_blueprint(settings_bp)
app.register_blueprint(categories_bp)
app.register_blueprint(savings_goals_bp)
app.register_blueprint(notifications_bp)
app.register_blueprint(export_bp)
app.register_blueprint(report_bp)


# ==========================================================
# Project Directories
# ==========================================================

BASE_DIR = os.path.dirname(
    os.path.dirname(
        os.path.abspath(__file__)
    )
)


MODEL_DIR = os.path.join(
    BASE_DIR,
    "models"
)




# ==========================================================
# Load Final TabPFN Model
# ==========================================================
# The saved model was trained/fine-tuned on a GPU, so its tensors
# are tagged for CUDA. On a CPU-only host (a laptop without a GPU,
# or a deployed backend like Render's free/starter tier), loading
# and running it as-is fails: torch.load() can't map CUDA-tagged
# storages without an explicit CPU target, and separately, the
# model's inference engine tracks which device(s) it runs on
# independently of tensor storage - that isn't corrected by
# map_location and has to be moved explicitly, or predict()/SHAP
# calls try to query a CUDA device that doesn't exist and crash.
# Only patched when there's no real GPU, so this stays correct if
# the app is ever run somewhere with one.

if not torch.cuda.is_available():

    _original_torch_load = torch.load

    def _cpu_mapped_torch_load(*args, **kwargs):
        kwargs.setdefault("map_location", torch.device("cpu"))
        return _original_torch_load(*args, **kwargs)

    torch.load = _cpu_mapped_torch_load


MODEL_PATH = os.path.join(
    MODEL_DIR,
    "tabpfn_deploy_model.pkl"
)


model = joblib.load(
    MODEL_PATH
)


if not torch.cuda.is_available():

    model.to("cpu")


# ==========================================================
# Load Feature Names
# ==========================================================

FEATURE_NAMES_PATH = os.path.join(
    MODEL_DIR,
    "feature_names.pkl"
)


feature_names = joblib.load(
    FEATURE_NAMES_PATH
)

# Short names used across the app, in the model's feature order
APP_FEATURE_NAMES = [
    "Savings_Rate",
    "Expense_Ratio",
    "Essential_Spending_Ratio"
]

FEATURE_SET = "E" if any(str(name).endswith("_All") for name in feature_names) else "C"


# ==========================================================
# Load Class Names
# ==========================================================

CLASS_NAMES_PATH = os.path.join(
    MODEL_DIR,
    "class_names.pkl"
)


class_names = joblib.load(
    CLASS_NAMES_PATH
)


# ==========================================================
# Load SHAP Background
# ==========================================================

SHAP_BACKGROUND_PATH = os.path.join(
    MODEL_DIR,
    "shap_background.pkl"
)


shap_background = joblib.load(
    SHAP_BACKGROUND_PATH
)


# ==========================================================
# Create SHAP Explainer
# ==========================================================

explainer = ExactShapExplainer(
    model.predict_proba,
    shap_background
)


# ==========================================================
# Measure Test Accuracy (every time the backend starts)
# ==========================================================
# Runs the loaded model on the labelled training (16,000) and test
# (4,000) users saved by the notebook (results/01_clustered_dataset.csv)
# - about 20 s on a CPU, a few seconds on a GPU.
# Falls back to the notebook's saved figures if that file is missing.
# Printed after every prediction - see model_report.py.

# Extra check on a new random group of training and test users at each
# prediction, compared with the baseline below. Off by default; start
# the backend with LIVE_CHECK=1 to turn it on.
LIVE_CHECK = os.environ.get("LIVE_CHECK", "0") == "1"

# This prediction's accuracy from the user's own amounts: 100 slightly
# changed versions of the user (one extra model call). On by default;
# start the backend with USER_VERSIONS_CHECK=0 to turn it off.
USER_VERSIONS_CHECK = os.environ.get("USER_VERSIONS_CHECK", "1") != "0"

MODEL_PERFORMANCE = measure_test_performance(
    model,
    feature_names,
    os.path.join(BASE_DIR, "results", "01_clustered_dataset.csv")
) or load_model_performance(
    os.path.join(BASE_DIR, "results")
)

# Baseline for each prediction's check: the deployed model's train and
# test accuracy measured above on all 16,000 training and 4,000 test
# users - the same CPU result as the notebook's "Deployed TabPFN - Train
# vs Test" cell. The notebook's saved test accuracy
# (results/06_tabpfn_speed_tuning.csv) is only a fallback.
NOTEBOOK_PERFORMANCE = load_model_performance(os.path.join(BASE_DIR, "results"))

ACCURACY_BASELINE = {
    "test_accuracy": (MODEL_PERFORMANCE or NOTEBOOK_PERFORMANCE or {}).get("test_accuracy"),
    "train_accuracy": (MODEL_PERFORMANCE or {}).get("train_accuracy")
}

if ACCURACY_BASELINE["test_accuracy"] is not None:
    print(
        f"  Baseline       : deployed model test {ACCURACY_BASELINE['test_accuracy']:.2%}"
        + (
            f", train {ACCURACY_BASELINE['train_accuracy']:.2%}"
            if ACCURACY_BASELINE["train_accuracy"] is not None else ""
        )
        + " - each prediction's check must be within +/-5 percentage points",
        flush=True
    )


# ==========================================================
# Model Performance Route
# ==========================================================
# GET /model-performance shows the test accuracy measured when the
# backend started; ?refresh=1 measures it again right now on the
# training and test users (about 20 s on a CPU).

@app.route(
    "/model-performance",
    methods=["GET"]
)
def model_performance():

    global MODEL_PERFORMANCE

    if request.args.get("refresh") == "1":

        MODEL_PERFORMANCE = measure_test_performance(
            model,
            feature_names,
            os.path.join(BASE_DIR, "results", "01_clustered_dataset.csv")
        ) or MODEL_PERFORMANCE

    return jsonify({
        "success": MODEL_PERFORMANCE is not None,
        "model_performance": MODEL_PERFORMANCE
    })


# ==========================================================
# Home Route
# ==========================================================

@app.route(
    "/",
    methods=["GET"]
)
def home():

    return jsonify({
        "message":
            "Finlytics API",

        "status":
            "Backend is running"
    })


# ==========================================================
# Prediction Pipeline
# ==========================================================
# Shared by /predict (manual entry, or a hypothetical "Try
# Suggested Plan" re-run) and /analyse (real transaction data).
# Both hand this the same shaped `data` dict - Income,
# Desired_Savings, Rent, Groceries, Transport, Utilities,
# Entertainment, Eating_Out, and optionally Miscellaneous.

def run_prediction_pipeline(data):

        start_time = time.perf_counter()

        user_id = data.get("user_id")


        # ==================================================
        # Compute Financial Profile
        # ==================================================

        profile = compute_financial_profile(
            data
        )


        processed_data = build_model_input(
            profile
        )


        # ==================================================
        # Predict Spending Behaviour + SHAP Explanation
        # ==================================================
        # One model call gives both the prediction and its explanation,
        # as in the notebook's Final Deployment Check: exact SHAP values
        # add up to the predicted probabilities (base value + sum of
        # SHAP values = the model's probability for each class), so the
        # probabilities and the class come from the same call instead of
        # running the model three times (predict, predict_proba, SHAP).

        shap_values = explainer(
            processed_data
        )


        shap_array = np.asarray(
            shap_values.values
        )


        probabilities = np.clip(
            np.asarray(shap_values.base_values, dtype=float)
            + shap_array[0].sum(axis=0),
            0.0,
            1.0
        )


        predicted_class_index = int(
            np.argmax(probabilities)
        )


        predicted_class = str(
            class_names[predicted_class_index]
        )


        probability_result = {}


        for i, class_name in enumerate(
            class_names
        ):

            probability_result[
                str(class_name)
            ] = float(
                probabilities[i]
            )


        # ==================================================
        # User Feature Values
        # ==================================================

        user_features = {

            "Income":
                profile["Income"],

            "Desired_Savings":
                profile["Desired_Savings"],

            "Savings_Rate":
                profile["Savings_Rate"],

            "Expense_Ratio":
                profile["Expense_Ratio"],

            "Essential_Spending_Ratio":
                profile["Essential_Spending_Ratio"],

            "Miscellaneous":
                profile["Miscellaneous"],

            "Commitment_Ratio":
                profile["Commitment_Ratio"],

            "Total_Expenses":
                profile["Total_Expenses"]
        }


        # ==================================================
        # SHAP Explanation (for the predicted class)
        # ==================================================

        user_shap_values = shap_array[
            0,
            :,
            predicted_class_index
        ]


        shap_explanation = {}


        # The saved model uses the notebook's names
        # (Expense_Ratio_All, ...); the rest of the app - history,
        # recommendations, frontend - uses the short names, in the
        # same order (see build_model_input)
        for i, feature in enumerate(
            APP_FEATURE_NAMES
        ):

            if i < len(
                user_shap_values
            ):

                shap_explanation[
                    feature
                ] = float(
                    user_shap_values[i]
                )


        # ==================================================
        # Generate Recommendations
        # ==================================================

        recommendations = (
            generate_recommendations(
                predicted_class,
                profile,
                shap_explanation
            )
        )


        spending_plan = (
            build_spending_plan(
                profile,
                # Quick Analysis sends one "Other spending" amount
                # instead of a per-category breakdown
                data.get("miscellaneous_breakdown")
                if "miscellaneous_breakdown" in data
                else [{"category": "Miscellaneous", "amount": profile["Miscellaneous"]}]
                if profile["Miscellaneous"] > 0
                else []
            )
        )

        spending_plan["categories"] = attach_savings_goals(
            spending_plan["categories"],
            data.get("savings_goals")
        )


        explanation_text = (
            describe_shap_explanation(
                shap_explanation,
                predicted_class
            )
        )


        # ==================================================
        # Save Everything to SQLite
        # ==================================================
        # "save": False is sent by "Predict with Suggested Plan" on the
        # Quick Analysis page - a what-if run that shouldn't appear in
        # the user's history.

        if data.get("save", True) is False:

            database_result = {
                "created_at": datetime.now().isoformat(),
                "saved": False
            }

        else:

            database_result = save_prediction(

                financial_data=data,

                spending_behaviour=
                    predicted_class,

                probabilities=
                    probability_result,

                shap_values=
                    shap_explanation,

                recommendations=
                    recommendations,

                user_id=
                    user_id,

                month=
                    data.get("month")
            )


        # ==================================================
        # Return API Response
        # ==================================================

        response = {

            "success":
                True,

            "spending_behaviour":
                predicted_class,

            "probabilities":
                probability_result,

            "features":
                user_features,

            "shap_explanation":
                shap_explanation,

            "top_shap_feature":
                get_top_shap_feature(shap_explanation),

            "feature_levels":
                feature_levels(profile),

            "explanation_text":
                explanation_text,

            "spending_plan":
                spending_plan,

            "recommendations":
                recommendations,

            "savings_goals":
                data.get("savings_goals") or [],

            "created_at":
                database_result["created_at"],

            "database":
                database_result,

            "model_performance":
                MODEL_PERFORMANCE
        }

        elapsed_seconds = time.perf_counter() - start_time

        # This prediction's own accuracy check: a new random group of
        # training + test users (from the start-up predictions), compared
        # with ACCURACY_BASELINE within +/-5 percentage points. See
        # model_report.live_check
        check_start = time.perf_counter()

        response["live_check"] = live_check(model, ACCURACY_BASELINE) if LIVE_CHECK else None

        # This user's own check: is the prediction the user's correct
        # K-Means group, and the accuracy on 100 slightly changed
        # versions of this user - compared with the deployed train and
        # test accuracy
        user_case = user_case_check(model, processed_data, predicted_class, USER_VERSIONS_CHECK)

        response["original_test_accuracy"] = ACCURACY_BASELINE["test_accuracy"]
        response["original_train_accuracy"] = ACCURACY_BASELINE["train_accuracy"]
        response["user_prediction_correct"] = user_case["user_prediction_correct"] if user_case else None
        response["prediction_accuracy"] = user_case["prediction_accuracy"] if user_case else None
        response["user_case_accuracy"] = user_case.get("user_case_accuracy") if user_case else None

        log_prediction(
            FEATURE_SET,
            response,
            dict(zip(feature_names, np.asarray(processed_data).reshape(-1).tolist())),
            MODEL_PERFORMANCE,
            elapsed_seconds,
            response["live_check"],
            user_case,
            time.perf_counter() - check_start
        )

        return response


# ==========================================================
# Prediction Route (manual entry / Try Suggested Plan)
# ==========================================================

@app.route(
    "/predict",
    methods=["POST"]
)
def predict():

    try:

        data = request.get_json()

        if not data:

            return jsonify({
                "error":
                    "No financial data was provided."
            }), 400

        request_user_id = data.get("user_id")

        if request_user_id is not None:

            guard = verified_email_required(int(request_user_id))

            if guard:
                return guard

        return jsonify(run_prediction_pipeline(data))

    except Exception as e:

        return jsonify({

            "success":
                False,

            "error":
                str(e)

        }), 500


# ==========================================================
# Feature Set E Commitments From Transactions
# ==========================================================
# Transactions in the Healthcare, Education, Insurance and
# Loan_Repayment categories are Feature Set E inputs. Everything else
# in the Miscellaneous bucket (Transfer, Others, custom categories)
# stays outside the model, as in the notebook.

COMMITMENT_CATEGORY_NAMES = {
    "healthcare": "Healthcare",
    "education": "Education",
    "insurance": "Insurance",
    "loan_repayment": "Loan_Repayment",
    "loan repayment": "Loan_Repayment"
}


def split_commitment_categories(miscellaneous_breakdown):

    commitments = {
        "Healthcare": 0,
        "Education": 0,
        "Insurance": 0,
        "Loan_Repayment": 0
    }

    other_categories = []

    for entry in miscellaneous_breakdown:

        key = COMMITMENT_CATEGORY_NAMES.get(entry["category"].strip().lower())

        if key:
            commitments[key] += entry["amount"]
        else:
            other_categories.append(entry)

    return commitments, other_categories


# ==========================================================
# Spending Behaviour Analysis From Real Transactions
# ==========================================================
# Aggregates the user's own Income/Expense transactions for a
# month (plus their saved savings goal as Desired_Savings) into
# the same shaped input /predict expects, then runs the same
# pipeline - so the model, SHAP explainer and recommendation
# engine never see a difference between manual and real data.

@app.route(
    "/analyse",
    methods=["POST"]
)
def analyse():

    try:

        payload = request.get_json()

        if not payload:

            return jsonify({
                "error": "No request data was provided."
            }), 400

        try:
            user_id = int(payload["user_id"])

        except (KeyError, TypeError, ValueError):

            return jsonify({
                "error": "user_id is required."
            }), 400

        guard = verified_email_required(user_id)

        if guard:
            return guard

        month = payload.get("month") or date.today().strftime("%Y-%m")

        ensure_recurring_income_for_month(user_id, month)

        income = get_income_total(user_id, month)
        expense_totals = get_expense_totals_for_ml(user_id, month)
        miscellaneous_breakdown = get_miscellaneous_breakdown_for_ml(user_id, month)
        savings_funded_categories = get_savings_funded_totals_by_category(user_id, month)
        desired_savings = get_savings_goal(user_id)
        savings_goals = get_savings_goals(user_id)

        # Feature Set E: Healthcare, Education, Insurance and
        # Loan_Repayment are model inputs, so their categories are
        # taken out of the Miscellaneous bucket
        commitments, miscellaneous_breakdown = split_commitment_categories(
            miscellaneous_breakdown
        )

        data = {
            "user_id": user_id,
            "Income": income,
            "Desired_Savings": desired_savings,
            **commitments,
            "Rent": expense_totals["Rent"],
            "Groceries": expense_totals["Groceries"],
            "Transport": expense_totals["Transport"],
            "Utilities": expense_totals["Utilities"],
            "Entertainment": expense_totals["Entertainment"],
            "Eating_Out": expense_totals["Eating_Out"],
            "Miscellaneous": max(expense_totals["Miscellaneous"] - sum(commitments.values()), 0),
            "miscellaneous_breakdown": miscellaneous_breakdown,
            "savings_goals": savings_goals,
            "month": month
        }

        result = run_prediction_pipeline(data)
        result["month"] = month
        result["savings_funded_categories"] = savings_funded_categories

        return jsonify(result)

    except Exception as e:

        return jsonify({

            "success":
                False,

            "error":
                str(e)

        }), 500


# ==========================================================
# Run Flask Application
# ==========================================================

if __name__ == "__main__":

    # Render (and most hosts) assign the port to listen on via $PORT
    # and expect the app to bind 0.0.0.0, not localhost, so it can
    # route external traffic in - falls back to the old local-dev
    # defaults when $PORT isn't set. debug=True is a security risk in
    # production (it enables the interactive in-browser debugger), so
    # it now only turns on when explicitly requested locally via
    # FLASK_DEBUG=true.

    app.run(

        debug=os.environ.get("FLASK_DEBUG", "false").lower() == "true",

        host="0.0.0.0",

        port=int(os.environ.get("PORT", 5000))
    )