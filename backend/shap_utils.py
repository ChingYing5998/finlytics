# ==========================================================
# shap_utils.py
# Exact SHAP values - same function as the training notebook
# ==========================================================
# The notebook saves the SHAP background as a shap.kmeans summary
# (weighted cluster centres). shap.Explainer can't use that object,
# so the backend uses the notebook's own exact_shap_values(), which
# applies the weights - the app's SHAP values then match the
# notebook exactly.

import itertools
from math import factorial
from types import SimpleNamespace

import numpy as np


def exact_shap_values(predict_proba, X_explain, background):
    # Exact SHAP values (same result as KernelExplainer), but the
    # model is called only ONCE for all rows instead of once per row.
    # The background can be rows (e.g. shap.sample) or a weighted
    # summary from shap.kmeans.

    if hasattr(background, "data") and hasattr(background, "weights"):
        background_weights = np.asarray(background.weights, dtype=float)
        background = background.data
    else:
        background_weights = None

    X_explain = np.asarray(X_explain, dtype=float)
    background = np.asarray(background, dtype=float)

    if background_weights is None:
        background_weights = np.ones(len(background))

    background_weights = background_weights / background_weights.sum()

    n_samples, n_features = X_explain.shape
    n_background = len(background)

    # Every combination of "feature known / replaced by background"
    subsets = list(itertools.product([0, 1], repeat=n_features))
    masks = np.array(subsets, dtype=bool)

    rows = np.where(
        masks[None, :, None, :],
        X_explain[:, None, None, :],
        background[None, None, :, :]
    )

    # One model call for all rows
    probs = predict_proba(rows.reshape(-1, n_features))
    n_classes = probs.shape[1]

    # (Weighted) average prediction for each combination
    values = np.tensordot(
        probs.reshape(n_samples, len(subsets), n_background, n_classes),
        background_weights,
        axes=([2], [0])
    )

    position = {s: k for k, s in enumerate(subsets)}
    shap_array = np.zeros((n_samples, n_features, n_classes))

    for k, s in enumerate(subsets):
        size = sum(s)
        if size == n_features:
            continue
        weight = (
            factorial(size)
            * factorial(n_features - size - 1)
            / factorial(n_features)
        )
        for j in range(n_features):
            if s[j] == 0:
                with_j = list(s)
                with_j[j] = 1
                shap_array[:, j, :] += weight * (
                    values[:, position[tuple(with_j)], :]
                    - values[:, k, :]
                )

    expected_value = values[0, position[(0,) * n_features], :]

    return [shap_array[:, :, c] for c in range(n_classes)], expected_value


class ExactShapExplainer:
    """
    Drop-in replacement for shap.Explainer(model.predict_proba,
    background): calling it returns an object whose .values has shape
    (n_rows, n_features, n_classes).
    """

    def __init__(self, predict_proba, background):
        self.predict_proba = predict_proba
        self.background = background

    def __call__(self, X):
        values, expected_value = exact_shap_values(self.predict_proba, X, self.background)
        return SimpleNamespace(
            values=np.stack(values, axis=2),
            base_values=expected_value
        )


# ==========================================================
# SHAP waterfall plot (same plot as the training notebook)
# ==========================================================
# Drawn with shap.waterfall_plot, as in the notebook's "Local
# explanation - waterfall plot" cell, and returned as a base64 PNG for
# the web page. pyplot isn't thread-safe, so plots are drawn one at a
# time (Flask can handle requests in parallel threads).

import base64
import io
import threading

_plot_lock = threading.Lock()

# Feature labels on the plot, in the model's feature order (Feature
# Set E); the user's ratios are shown as percentages
WATERFALL_FEATURE_NAMES = [
    "Desired Savings Rate (%)",
    "Expense Ratio (%)",
    "Essential Spending Ratio (%)"
]


# The ratios exactly as the waterfall plot shows them (in %, rounded to
# 2 decimals). The page uses these same numbers in its SHAP table and
# plain-words text, so every number matches the plot.
def waterfall_display_values(data):

    return np.round(np.asarray(data, dtype=float), 2)


def shap_waterfall_png(values, base_value, data, feature_names):

    import matplotlib

    matplotlib.use("Agg")

    import matplotlib.pyplot as plt
    import shap

    with _plot_lock:

        shap.waterfall_plot(
            shap.Explanation(
                values=np.asarray(values, dtype=float),
                base_values=float(base_value),
                # Ratios rounded to 2 decimals (32.05, not 32.051)
                data=waterfall_display_values(data),
                feature_names=list(feature_names)
            ),
            show=False
        )

        figure = plt.gcf()
        figure.set_size_inches(8, 3.6)

        buffer = io.BytesIO()
        figure.savefig(buffer, format="png", dpi=110, bbox_inches="tight")
        plt.close(figure)

    return base64.b64encode(buffer.getvalue()).decode("ascii")
