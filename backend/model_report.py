import csv
import os
import re
import time
from datetime import datetime


# ==========================================================
# Model Performance + Prediction Log
# ==========================================================
# Accuracy is a property of the model, not of one prediction (a single
# user has no known "correct" answer), so it is measured on the 4,000
# test users the model never saw. measure_test_performance() runs the
# loaded model on them every time the backend starts, so the accuracy
# printed is measured live, not copied from the notebook.
# load_model_performance() reads the notebook's saved figures and is
# only used as a fallback if the labelled test set isn't available.
#
# The figures are printed after every prediction together with that
# prediction's class, confidence, SHAP values and response time, and
# returned to the frontend as "model_performance".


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

    test_set = dataset[dataset["Split"] == "Test"]

    start = time.perf_counter()

    with torch.no_grad():
        predictions = model.predict(test_set[feature_names].to_numpy(np.float32))

    seconds = time.perf_counter() - start

    performance = {
        "model": "TabPFN v3 (pre-trained)",
        "configuration": "Deployed model (loaded from models/)",
        "test_accuracy": float(accuracy_score(test_set["Spending_Behaviour"], predictions)),
        "test_macro_f1": float(f1_score(test_set["Spending_Behaviour"], predictions, average="macro")),
        "test_users": int(len(test_set)),
        "measured_live": True,
        "measured_at": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
        "measure_seconds": round(seconds, 2)
    }

    print(
        f"\n Model check: test accuracy {performance['test_accuracy']:.2%}, "
        f"Macro F1 {performance['test_macro_f1']:.4f} on "
        f"{performance['test_users']:,} test users "
        f"(measured now in {seconds:.1f} s)",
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
        print(
            f" Test accuracy     : {performance['test_accuracy']:.2%}"
            f"  (Macro F1 {performance['test_macro_f1']:.4f},"
            f" {performance['test_users']:,} test users)"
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
