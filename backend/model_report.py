import csv
import os
import platform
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
# Every prediction is checked against the user's correct group from
# the K-Means rule. Its accuracy (a percentage from 100 slightly changed
# versions of the user's ratios; USER_VERSIONS_CHECK=0 turns them off)
# is compared with the deployed model's train and test accuracy.
# live_check() is an optional extra (LIVE_CHECK=1, a new random group of
# training and test users). The figures are printed after every
# prediction together with its class, confidence, SHAP values and
# response time, and returned to the frontend.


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

# Stability: does the accuracy stay about the same on different groups
# of test users? 100 random groups of 1,000 test users at start-up, and
# a fresh random group of 500 training + 500 test users at every
# prediction.
STABILITY_GROUPS = 100
STABILITY_GROUP_SIZE = 1000
LIVE_CHECK_SIZE = 500

# Each prediction's check must be within this many percentage points
# of the baseline (the notebook's test accuracy and the full training
# accuracy) to count as consistent
TOLERANCE_POINTS = 5

# Labelled users kept in memory for the live check (set at start-up)
_labelled = {}

# Per-user check: 100 slightly changed versions of the user (up to
# +/-2%), each checked against its correct K-Means group
USER_CASE_VERSIONS = 100
USER_CASE_CHANGE = 0.02

# K-Means rule for a user's correct group (set at start-up): the
# clustering scaler (fitted on the training users) and the cluster
# centres - K-Means puts every user in the group with the nearest centre
_kmeans_rule = {}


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

        # Kept for live_check: the deployed model always gives the same
        # answer for the same user, so each prediction's check samples
        # these instead of running the model on 1,000 users again
        _labelled[split] = (features, labels, predictions)

        scores[split] = {
            "accuracy": float(accuracy_score(labels, predictions)),
            "macro_f1": float(f1_score(labels, predictions, average="macro")),
            "users": int(len(rows)),
            "correct": predictions == labels
        }

    # K-Means rule for the per-user check: same scaler as the
    # clustering step (fitted on the training users) and the centre of
    # each labelled group
    from sklearn.preprocessing import StandardScaler

    train_features, train_labels, _ = _labelled["Train"]
    scaler = StandardScaler().fit(train_features)
    train_scaled = scaler.transform(train_features)

    _kmeans_rule["scaler"] = scaler
    _kmeans_rule["centres"] = {
        label: train_scaled[train_labels == label].mean(axis=0)
        for label in np.unique(train_labels)
    }

    # Stability test: accuracy on 100 different random groups of test
    # users (from the predictions above, so no extra model runs)
    rng = np.random.default_rng()
    correct = scores["Test"]["correct"]
    group_accuracies = np.array([
        correct[rng.choice(len(correct), STABILITY_GROUP_SIZE, replace=False)].mean()
        for _ in range(STABILITY_GROUPS)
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
        "test_stability": {
            "groups": STABILITY_GROUPS,
            "group_size": STABILITY_GROUP_SIZE,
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
        f"\n Model check (measured now in {seconds:.1f} s)\n"
        f"  Running on     : {DEVICE}\n"
        f"  Train accuracy : {performance['train_accuracy']:.2%}"
        f"  (Macro F1 {performance['train_macro_f1']:.4f}, {performance['train_users']:,} users)\n"
        f"  Test accuracy  : {performance['test_accuracy']:.2%}"
        f"  (Macro F1 {performance['test_macro_f1']:.4f}, {performance['test_users']:,} users)\n"
        f"  Difference     : {performance['accuracy_gap'] * 100:+.2f} percentage points\n"
        f"  Verdict        : {performance['verdict']}\n"
        f"  Stability      : {STABILITY_GROUPS} random groups of {STABILITY_GROUP_SIZE:,} test users -> "
        f"average {group_accuracies.mean():.2%}, lowest {group_accuracies.min():.2%}, "
        f"highest {group_accuracies.max():.2%} (std {group_accuracies.std() * 100:.2f} points)",
        flush=True
    )

    return performance


def live_check(model, baseline=None):
    """
    Each prediction's own train and test accuracy: a NEW random group of
    LIVE_CHECK_SIZE training and LIVE_CHECK_SIZE test users is drawn at
    every prediction and the deployed model's answers for them are
    checked against their K-Means labels. The answers come from the
    start-up run of the same model on all users (the model is fixed, so
    running it again on the same users gives the same answers), which
    makes the check instant. Each accuracy is compared with the baseline
    - the deployed model's train and test accuracy - and passes if it is
    within TOLERANCE_POINTS percentage points. Returns None if the
    labelled users weren't loaded.
    """

    if not _labelled:
        return None

    import numpy as np
    from sklearn.metrics import f1_score

    rng = np.random.default_rng()
    result = {"sample_size": LIVE_CHECK_SIZE, "tolerance_points": TOLERANCE_POINTS}

    for split, (_, labels, predictions) in _labelled.items():

        rows = rng.choice(len(labels), min(LIVE_CHECK_SIZE, len(labels)), replace=False)

        key = split.lower()

        result[f"{key}_accuracy"] = float((predictions[rows] == labels[rows]).mean())
        result[f"{key}_macro_f1"] = float(f1_score(labels[rows], predictions[rows], average="macro"))

        reference = (baseline or {}).get(f"{key}_accuracy")

        if reference is not None:
            difference = (result[f"{key}_accuracy"] - reference) * 100
            result[f"{key}_baseline"] = reference
            result[f"{key}_difference_points"] = difference
            result[f"{key}_within_tolerance"] = abs(difference) <= TOLERANCE_POINTS

    result["accuracy_gap"] = result["train_accuracy"] - result["test_accuracy"]
    result["verdict"] = fit_verdict(result["train_accuracy"], result["test_accuracy"])

    return result


def kmeans_label(rows):
    """Correct group for each row by the K-Means rule (nearest cluster centre)."""

    import numpy as np

    scaled = _kmeans_rule["scaler"].transform(np.asarray(rows, dtype=float))
    labels = list(_kmeans_rule["centres"])
    distances = np.stack(
        [np.linalg.norm(scaled - _kmeans_rule["centres"][label], axis=1) for label in labels],
        axis=1
    )

    return np.array(labels)[distances.argmin(axis=1)]


def user_case_check(model, user_features, predicted_class, with_versions=True):
    """
    Checks THIS user's prediction:
      - user_prediction_correct: the prediction matches the user's
        correct group by the K-Means rule (the rule that labelled the
        dataset)
      - prediction_accuracy: this prediction's accuracy - 100% if it
        matches the user's correct group, 0% if not
      - user_case_accuracy (only with with_versions): accuracy on 100
        slightly changed versions of this user (up to +/-2%), each
        checked against its own K-Means group
    Returns None if the labelled users weren't loaded at start-up.
    """

    if not _kmeans_rule:
        return None

    import numpy as np
    import torch
    from sklearn.metrics import accuracy_score

    user_features = np.asarray(user_features, dtype=float).reshape(1, -1)

    expected_class = str(kmeans_label(user_features)[0])
    prediction_correct = str(predicted_class) == expected_class

    # accuracy = correct predictions / total predictions, calculated with
    # scikit-learn's accuracy_score (the same function as the notebook)
    prediction_accuracy = float(accuracy_score([expected_class], [str(predicted_class)]))

    if not with_versions:
        return {
            "expected_class": expected_class,
            "user_prediction_correct": prediction_correct,
            "prediction_accuracy": prediction_accuracy
        }

    rng = np.random.default_rng()
    versions = user_features * (
        1 + rng.uniform(-USER_CASE_CHANGE, USER_CASE_CHANGE, size=(USER_CASE_VERSIONS, user_features.shape[1]))
    )

    with torch.no_grad():
        version_predictions = model.predict(versions.astype(np.float32))

    version_labels = kmeans_label(versions)
    correct = version_predictions == version_labels

    # Accuracy on the 100 versions = correct versions / 100
    user_case_accuracy = float(accuracy_score(version_labels, version_predictions))

    def counts(values):
        names, totals = np.unique(np.asarray(values).astype(str), return_counts=True)
        return {str(name): int(total) for name, total in zip(names, totals)}

    return {
        "expected_class": expected_class,
        "user_prediction_correct": prediction_correct,
        "prediction_accuracy": prediction_accuracy,
        "user_case_accuracy": user_case_accuracy,
        "versions": USER_CASE_VERSIONS,
        "change": USER_CASE_CHANGE,
        "correct_versions": int(correct.sum()),
        "model_counts": counts(version_predictions),
        "kmeans_counts": counts(version_labels),
        "lowest": versions.min(axis=0).tolist(),
        "highest": versions.max(axis=0).tolist()
    }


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


def log_prediction(feature_set, result, model_features, performance, elapsed_seconds, live=None, user_case=None, check_seconds=None):
    """
    Prints one short block per prediction:
      1. the result (category, confidence, device)
      2. PREDICTION ACCURACY - based on this user's amounts: the
         prediction repeated on 100 slightly changed versions of the
         user's ratios, each checked against its correct K-Means group,
         next to the deployed model's train and test accuracy, within
         +/-5 points
      3. optional extra: a random group of training and test users
      4. SHAP and response time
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

    checks = []

    def comparison_rows(accuracy):
        # This accuracy next to the deployed model's train and test
        # accuracy, within +/-TOLERANCE_POINTS percentage points
        for name, baseline in [
            ("Train", result.get("original_train_accuracy")),
            ("Test", result.get("original_test_accuracy"))
        ]:
            if baseline is None:
                continue
            gap = (accuracy - baseline) * 100
            within = abs(gap) <= TOLERANCE_POINTS
            checks.append(within)
            print(
                f" vs {name.lower() + ' accuracy':14}{accuracy:>16.2%}{baseline:>17.2%}"
                f"{gap:>+10.2f} pts   {'Yes' if within else 'NO'}"
            )

    if user_case:
        print()
        print(" PREDICTION ACCURACY (based on this user's amounts)")
        print(
            f" This user       : prediction {behaviour}, correct group (K-Means) "
            f"{user_case['expected_class']} -> {'correct' if user_case['user_prediction_correct'] else 'WRONG'}"
        )

        if "user_case_accuracy" in user_case:
            # Percentage from this user's own amounts: the prediction is
            # repeated on 100 versions of the user's ratios (each changed
            # by up to +/-2%) and each is checked against its correct group
            ranges = ", ".join(
                f"{name} {low:.3f}-{high:.3f}"
                for name, low, high in zip(model_features, user_case["lowest"], user_case["highest"])
            )
            print(
                f" Versions        : {user_case['versions']} versions of this user's ratios "
                f"(each changed by up to +/-{user_case['change']:.0%})"
            )
            print(f" Versions range  : {ranges}")
            print(f" Model predicted : {user_case['model_counts']}")
            print(f" Correct groups  : {user_case['kmeans_counts']}")
            print(
                f" Accuracy        : {user_case['correct_versions']}/{user_case['versions']} correct "
                f"= {user_case['user_case_accuracy']:.0%}"
            )
            accuracy = user_case["user_case_accuracy"]
        else:
            accuracy = user_case["prediction_accuracy"]

        print(f" {'':16}{'This prediction':>17}{'Deployed model':>17}{'Difference':>13}   Within +/-{TOLERANCE_POINTS}?")
        comparison_rows(accuracy)

        # Conclusion for this prediction's accuracy only (the random
        # group check below is shown as extra information)
        if checks:
            print(
                " Conclusion  : "
                + ("within +/-5 points of the deployed model's train and test accuracy [OK]"
                   if all(checks) else
                   "NOT within +/-5 points of the deployed model's accuracy [CHECK]")
            )

    if live:
        print()
        print(f" EXTRA: random group check (new random {live['sample_size']} training + {live['sample_size']} test users)")
        print(f" {'':16}{'Random group':>17}{'Deployed model':>17}{'Difference':>13}   Within +/-{TOLERANCE_POINTS}?")
        for split in ["Train", "Test"]:
            key = split.lower()
            if f"{key}_baseline" not in live:
                print(f" {split + ' accuracy':16}{live[f'{key}_accuracy']:>17.2%}")
                continue
            within = live[f"{key}_within_tolerance"]
            print(
                f" {split + ' accuracy':16}{live[f'{key}_accuracy']:>17.2%}"
                f"{live[f'{key}_baseline']:>17.2%}"
                f"{live[f'{key}_difference_points']:>+10.2f} pts"
                f"   {'Yes' if within else 'NO'}"
            )

    if not user_case and not performance:
        print(" Accuracy    : not available (results CSV files not found)")

    print()
    print(" SHAP        :", {name: round(value, 3) for name, value in result["shap_explanation"].items()})
    print(f" Time        : {elapsed_seconds:.2f} s (prediction + SHAP + recommendations)")
    if check_seconds is not None:
        print(f" Check time  : {check_seconds:.2f} s extra (accuracy checks above, not part of the prediction)")
    print(line, flush=True)
