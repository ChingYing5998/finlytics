import csv
import os
import platform
import re
import time
from datetime import datetime


# ==========================================================
# Model Benchmark + Prediction Stability + Prediction Log
# ==========================================================
# Accuracy needs a known correct label, so it is a property of the
# model measured offline on labelled users - the 16,000 training users
# and the 4,000 test users the model never saw - not of one live
# prediction (a new user has no known label).
# The notebook measures the deployed model's benchmark once and saves it
# (results/11_deployed_model_benchmark.csv); load_deployed_benchmark()
# reads it at start-up, so the live backend does no benchmark work.
# measure_test_performance() re-measures it from the loaded model and is
# only used if that file is missing (or on /model-performance?refresh=1);
# load_model_performance() reads the older speed-tuning results as a
# last fallback.
#
# For each live prediction, stability_check() runs a sensitivity
# analysis instead: 100 versions of the user's ratios, each changed by
# up to +/-2%, are predicted again, and stability is the share that
# keep the same category as the user's prediction (local robustness -
# whether tiny changes in the amounts flip the classification). The
# result is printed together with the prediction's class, confidence,
# SHAP values and response time, and returned to the frontend.


def running_device():
    # Where the model runs: the backend uses the GPU only when PyTorch
    # can see one, otherwise the CPU (the usual case, and the deployed one)
    import torch

    if torch.cuda.is_available():
        return "GPU (" + torch.cuda.get_device_name(0) + ")"

    return "CPU (" + (platform.processor() or platform.machine() or "unknown") + ")"


DEVICE = running_device()


# Train vs test accuracy shows whether the model predicts well on new
# users: almost the same = good fit, train much higher = overfitting,
# both low = underfitting.
GOOD_ACCURACY = 0.90
SMALL_GAP = 0.02
OVERFIT_GAP = 0.05

# Start-up check: does the test accuracy stay about the same on
# different random groups of test users?
TEST_GROUPS = 100
TEST_GROUP_SIZE = 1000

# Stability (sensitivity analysis) for each prediction: 100 versions of
# the user's ratios, each changed by up to +/-2%
STABILITY_VERSIONS = 100
STABILITY_CHANGE = 0.02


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
        features = rows[feature_names].to_numpy(np.float32)
        labels = rows["Spending_Behaviour"].to_numpy()

        with torch.no_grad():
            predictions = model.predict(features)

        scores[split] = {
            "accuracy": float(accuracy_score(labels, predictions)),
            "macro_f1": float(f1_score(labels, predictions, average="macro")),
            "users": int(len(rows)),
            "correct": predictions == labels
        }

    # Test accuracy on 100 different random groups of test users (from
    # the predictions above, so no extra model runs)
    rng = np.random.default_rng()
    correct = scores["Test"]["correct"]
    group_accuracies = np.array([
        correct[rng.choice(len(correct), TEST_GROUP_SIZE, replace=False)].mean()
        for _ in range(TEST_GROUPS)
    ])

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
        "test_groups": {
            "groups": TEST_GROUPS,
            "group_size": TEST_GROUP_SIZE,
            "mean": float(group_accuracies.mean()),
            "std": float(group_accuracies.std()),
            "min": float(group_accuracies.min()),
            "max": float(group_accuracies.max())
        },
        "verdict": fit_verdict(scores["Train"]["accuracy"], scores["Test"]["accuracy"]),
        "measured_live": True,
        "measured_at": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
        "measure_seconds": round(seconds, 2)
    }

    print(
        f"\n Model benchmark (measured now in {seconds:.1f} s)\n"
        f"  Running on     : {DEVICE}\n"
        f"  Train accuracy : {performance['train_accuracy']:.2%}"
        f"  (Macro F1 {performance['train_macro_f1']:.4f}, {performance['train_users']:,} users)\n"
        f"  Test accuracy  : {performance['test_accuracy']:.2%}"
        f"  (Macro F1 {performance['test_macro_f1']:.4f}, {performance['test_users']:,} users)\n"
        f"  Difference     : {performance['accuracy_gap'] * 100:+.2f} percentage points\n"
        f"  Verdict        : {performance['verdict']}\n"
        f"  Test groups    : {TEST_GROUPS} random groups of {TEST_GROUP_SIZE:,} test users -> "
        f"average {group_accuracies.mean():.2%}, lowest {group_accuracies.min():.2%}, "
        f"highest {group_accuracies.max():.2%} (std {group_accuracies.std() * 100:.2f} points)",
        flush=True
    )

    return performance


def stability_check(model, user_features, predicted_class):
    """
    Prediction stability (sensitivity analysis): the user's ratios are
    changed by up to +/-STABILITY_CHANGE to make STABILITY_VERSIONS
    versions, the model predicts them, and stability is the share of
    versions that keep the same category as the user's prediction. This
    measures local robustness, not accuracy - there is no correct label
    for a live user.
    """

    import numpy as np
    import torch

    user_features = np.asarray(user_features, dtype=float).reshape(1, -1)

    rng = np.random.default_rng()
    versions = user_features * (
        1 + rng.uniform(-STABILITY_CHANGE, STABILITY_CHANGE, size=(STABILITY_VERSIONS, user_features.shape[1]))
    )

    with torch.no_grad():
        version_predictions = np.asarray(model.predict(versions.astype(np.float32))).astype(str)

    same = version_predictions == str(predicted_class)
    names, totals = np.unique(version_predictions, return_counts=True)

    return {
        "versions": STABILITY_VERSIONS,
        "change": STABILITY_CHANGE,
        "same_category": int(same.sum()),
        "stability": float(same.mean()),
        "model_counts": {str(name): int(total) for name, total in zip(names, totals)},
        "lowest": versions.min(axis=0).tolist(),
        "highest": versions.max(axis=0).tolist()
    }


def load_deployed_benchmark(results_dir):
    """
    The deployed model's offline benchmark, saved once by the notebook
    (results/11_deployed_model_benchmark.csv), so the backend doesn't
    re-run the model on all 20,000 labelled users at every start-up.
    Returns None if the notebook hasn't saved it yet.
    """

    path = os.path.join(results_dir, "11_deployed_model_benchmark.csv")

    if not os.path.exists(path):
        return None

    with open(path, newline="") as file:
        row = next(csv.DictReader(file), None)

    if row is None:
        return None

    performance = {
        "model": row["Model"],
        "configuration": row["Configuration"],
        "reference_profiles": int(float(row["Reference Profiles"])) if row.get("Reference Profiles") else None,
        "train_accuracy": float(row["Train Accuracy"]),
        "train_macro_f1": float(row["Train Macro F1"]),
        "train_users": int(float(row["Train Users"])),
        "test_accuracy": float(row["Test Accuracy"]),
        "test_macro_f1": float(row["Test Macro F1"]),
        "test_users": int(float(row["Test Users"])),
        "accuracy_gap": float(row["Train Accuracy"]) - float(row["Test Accuracy"]),
        "verdict": fit_verdict(float(row["Train Accuracy"]), float(row["Test Accuracy"])),
        "measured_live": False,
        "measured_on": row.get("Measured On")
    }

    print(
        f"\n Model benchmark (offline, from the notebook: {os.path.basename(path)})\n"
        f"  Running on     : {DEVICE}\n"
        f"  Configuration  : {performance['configuration']}\n"
        f"  Train accuracy : {performance['train_accuracy']:.2%}"
        f"  (Macro F1 {performance['train_macro_f1']:.4f}, {performance['train_users']:,} users)\n"
        f"  Test accuracy  : {performance['test_accuracy']:.2%}"
        f"  (Macro F1 {performance['test_macro_f1']:.4f}, {performance['test_users']:,} users)\n"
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


def log_prediction(feature_set, result, model_features, elapsed_seconds, stability=None, stability_seconds=None):
    """
    Prints one short block per prediction: the result (category,
    confidence, device), its stability under small input changes, the
    SHAP values and the response time. The model benchmark is printed
    once at start-up, not per prediction.
    """

    line = "=" * 66
    behaviour = result["spending_behaviour"]
    confidence = result["probabilities"][behaviour]

    print(f"\n{line}")
    print(f" PREDICTION (Feature Set {feature_set})")
    print(line)
    print(f" Result      : {behaviour}  (confidence {confidence:.1%})")
    print(f" Running on  : {DEVICE}")
    print(" Input       :", {name: round(value, 4) for name, value in model_features.items()})

    if stability:
        ranges = ", ".join(
            f"{name} {low:.3f}-{high:.3f}"
            for name, low, high in zip(model_features, stability["lowest"], stability["highest"])
        )
        print()
        print(
            f" STABILITY ({stability['versions']} versions of this user's ratios, "
            f"each changed by up to +/-{stability['change']:.0%})"
        )
        print(f" Versions range  : {ranges}")
        print(f" Model predicted : {stability['model_counts']}")
        print(
            f" Same category   : {stability['same_category']}/{stability['versions']} "
            f"= {stability['stability']:.0%} stable"
        )

    print()
    print(" SHAP        :", {name: round(value, 3) for name, value in result["shap_explanation"].items()})
    print(f" Time        : {elapsed_seconds:.2f} s (prediction + SHAP + recommendations)")
    if stability_seconds is not None:
        print(f" Stability   : {stability_seconds:.2f} s extra (sensitivity analysis, not part of the prediction)")
    print(line, flush=True)
