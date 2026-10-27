import csv
import os
import re
import time
from datetime import datetime


# ==========================================================
# Model Performance + Prediction Log
# ==========================================================
# Accuracy is a property of the model, not of one prediction (a single
# user has no known "correct" answer), so it is measured on users whose
# label is known: the 16,000 training users and the 4,000 test users
# the model never saw. measure_test_performance() runs the loaded model
# on both every time the backend starts, so the accuracy printed is
# measured live, not copied from the notebook.
# load_model_performance() reads the notebook's saved figures and is
# only used as a fallback if the labelled test set isn't available.
#
# The figures are printed after every prediction together with that
# prediction's class, confidence, SHAP values and response time, and
# returned to the frontend as "model_performance".


# Train vs test accuracy shows whether the model predicts well on new
# users: almost the same = good fit, train much higher = overfitting,
# both low = underfitting.
GOOD_ACCURACY = 0.90
SMALL_GAP = 0.02
OVERFIT_GAP = 0.05


def fit_verdict(train_accuracy, test_accuracy):

    gap = train_accuracy - test_accuracy

    if test_accuracy < GOOD_ACCURACY and train_accuracy < GOOD_ACCURACY:
        return "Underfitting - both train and test accuracy are low"

    if gap >= OVERFIT_GAP:
        return "Overfitting - train accuracy is much higher than test accuracy"

    if abs(gap) < SMALL_GAP:
        return "Good fit - train and test accuracy are high and almost the same"

    return "Acceptable - small difference between train and test accuracy"


def measure_test_performance(model, feature_names, labelled_dataset_path):

    import numpy as np
    import pandas as pd
    import torch
    from sklearn.metrics import accuracy_score, f1_score

    if not os.path.exists(labelled_dataset_path):
        return None

    feature_names = [str(name) for name in feature_names]

    dataset = pd.read_csv(
        labelled_dataset_path,
        usecols=feature_names + ["Spending_Behaviour", "Split"]
    )

    start = time.perf_counter()

    scores = {}

    # Train = the 16,000 users the model learned from,
    # Test = the 4,000 users it never saw
    for split in ("Train", "Test"):

        rows = dataset[dataset["Split"] == split]

        with torch.no_grad():
            predictions = model.predict(rows[feature_names].to_numpy(np.float32))

        scores[split] = {
            "accuracy": float(accuracy_score(rows["Spending_Behaviour"], predictions)),
            "macro_f1": float(f1_score(rows["Spending_Behaviour"], predictions, average="macro")),
            "users": int(len(rows))
        }

    seconds = time.perf_counter() - start

    performance = {
        "model": "TabPFN v3 (pre-trained)",
        "configuration": "Deployed model (loaded from models/)",
        "train_accuracy": scores["Train"]["accuracy"],
        "train_macro_f1": scores["Train"]["macro_f1"],
        "train_users": scores["Train"]["users"],
        "test_accuracy": scores["Test"]["accuracy"],
        "test_macro_f1": scores["Test"]["macro_f1"],
        "test_users": scores["Test"]["users"],
        "accuracy_gap": scores["Train"]["accuracy"] - scores["Test"]["accuracy"],
        "verdict": fit_verdict(scores["Train"]["accuracy"], scores["Test"]["accuracy"]),
        "measured_live": True,
        "measured_at": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
        "measure_seconds": round(seconds, 2)
    }

    print(
        f"\n Model check (measured now in {seconds:.1f} s)\n"
        f"  Train accuracy : {performance['train_accuracy']:.2%}"
        f"  (Macro F1 {performance['train_macro_f1']:.4f}, {performance['train_users']:,} users)\n"
        f"  Test accuracy  : {performance['test_accuracy']:.2%}"
        f"  (Macro F1 {performance['test_macro_f1']:.4f}, {performance['test_users']:,} users)\n"
        f"  Difference     : {performance['accuracy_gap'] * 100:+.2f} percentage points\n"
        f"  Verdict        : {performance['verdict']}",
        flush=True
    )

    return performance


def load_model_performance(results_dir):

    inference_path = os.path.join(results_dir, "07_model_inference_time.csv")
    tuning_path = os.path.join(results_dir, "06_tabpfn_speed_tuning.csv")

    if not (os.path.exists(inference_path) and os.path.exists(tuning_path)):
        return None

    with open(inference_path, newline="") as file:
        deployed = next(
            (row for row in csv.DictReader(file) if row["Model"] == "TabPFN v3 (deployed)"),
            None
        )

    if deployed is None:
        return None

    # e.g. "Pre-trained TabPFN, 2000 rows, n_estimators=1"
    match = re.search(r"(\d[\d,]*) rows", deployed["Configuration"])
    context_size = int(match.group(1).replace(",", "")) if match else None

    with open(tuning_path, newline="") as file:
        tuning = next(
            (
                row for row in csv.DictReader(file)
                if row["Experiment"].startswith("Step 3")
                and context_size is not None
                and int(float(row["Context Size"])) == context_size
            ),
            None
        )

    if tuning is None:
        return None

    return {
        "model": "TabPFN v3 (pre-trained)",
        "configuration": deployed["Configuration"],
        "test_accuracy": float(tuning["Test Accuracy"]),
        "test_macro_f1": float(tuning["Test Macro F1"]),
        "validation_macro_f1": float(tuning["Validation Macro F1"]),
        "test_users": 4000,
        "measured_live": False
    }


def log_prediction(feature_set, result, model_features, performance, elapsed_seconds):

    line = "=" * 62

    print(f"\n{line}")
    print(f" PREDICTION (Feature Set {feature_set})")
    print(line)

    if performance:
        print(f" Model             : {performance['model']}")
        print(f" Configuration     : {performance['configuration']}")
        if "train_accuracy" in performance:
            print(
                f" Train accuracy    : {performance['train_accuracy']:.2%}"
                f"  (Macro F1 {performance['train_macro_f1']:.4f},"
                f" {performance['train_users']:,} training users)"
            )
        print(
            f" Test accuracy     : {performance['test_accuracy']:.2%}"
            f"  (Macro F1 {performance['test_macro_f1']:.4f},"
            f" {performance['test_users']:,} test users)"
        )
        if "verdict" in performance:
            print(
                f" Train - test      : {performance['accuracy_gap'] * 100:+.2f} percentage points"
                f" -> {performance['verdict']}"
            )
        if performance.get("measured_live"):
            print(f" Measured          : live at {performance['measured_at']} (when the backend started)")
        else:
            print(" Measured          : from the notebook's saved results")
    else:
        print(" Test accuracy     : not available (results CSV files not found)")

    print(" Input features    :", {name: round(value, 4) for name, value in model_features.items()})
    print(f" Prediction        : {result['spending_behaviour']}")

    confidence = result["probabilities"][result["spending_behaviour"]]
    print(f" Confidence        : {confidence:.1%}")
    print(" Probabilities     :", {name: f"{value:.1%}" for name, value in result["probabilities"].items()})
    print(" SHAP values       :", {name: round(value, 4) for name, value in result["shap_explanation"].items()})
    print(f" Top SHAP feature  : {result['top_shap_feature']}")
    print(f" Recommendations   : {len(result['recommendations'])}")
    print(f" Response time     : {elapsed_seconds:.2f} s (prediction + SHAP + recommendations)")
    print(line, flush=True)
