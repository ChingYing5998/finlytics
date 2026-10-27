import csv
import os
import re


# ==========================================================
# Model Performance + Prediction Log
# ==========================================================
# Accuracy is a property of the model, not of one prediction, so it is
# read once from the notebook's saved results (the deployed TabPFN's
# test scores) and printed in the backend terminal after every
# prediction, together with that prediction's class, confidence, SHAP
# values and response time. The same performance figures are also
# returned to the frontend as "model_performance".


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
        "test_users": 4000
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
