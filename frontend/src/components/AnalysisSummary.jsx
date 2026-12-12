import { useEffect, useRef, useState } from "react";

import { API_BASE } from "../api";
import { useAuth } from "../context/useAuth";
import MoneyBreakdown from "./MoneyBreakdown";
import BehaviourIcon from "./BehaviourIcon";
import {
  BEHAVIOUR_META,
  featureDisplayName,
  formatCurrency,
  formatPercent,
  formatMonthLabel
} from "../pages/aiAnalysisShared";

// Shared by AIAnalysis (a live result) and FinancialHistoryDetail (a past one, rebuilt from stored
// data).

const BEHAVIOUR_DESCRIPTIONS = {
  Healthy: "You are generally managing your spending well. Keep up your good financial habits!",
  Moderate: "Your spending is reasonable, but there's room to tighten a few areas.",
  Unhealthy: "Your spending pattern may need attention. See the recommendations below."
};

const formatGeneratedAt = (isoString) => {
  const date = isoString ? new Date(isoString) : new Date();

  if (Number.isNaN(date.getTime())) return "";

  return date.toLocaleDateString(undefined, {
    day: "2-digit", month: "short", year: "numeric"
  }) + ", " + date.toLocaleTimeString(undefined, {
    hour: "2-digit", minute: "2-digit"
  });
};

// Offline benchmark of the deployed model (accuracy needs a known label, so it describes the
// model, not one live prediction).
const DEFAULT_BENCHMARK = {
  reference_profiles: 2000,
  test_macro_f1: 0.9980,
  test_accuracy: 0.9982,
  test_users: 4000
};

function ModelBenchmarkInfo({ benchmark }) {
  const figures = { ...DEFAULT_BENCHMARK, ...(benchmark || {}) };
  const [open, setOpen] = useState(false);
  const boxRef = useRef(null);

  // Tapping anywhere else closes it (phones don't move focus away from the button on a tap, so
  // onBlur alone never fires there)
  useEffect(() => {
    if (!open) return undefined;

    const closeIfOutside = (event) => {
      if (boxRef.current && !boxRef.current.contains(event.target)) setOpen(false);
    };

    document.addEventListener("pointerdown", closeIfOutside);
    return () => document.removeEventListener("pointerdown", closeIfOutside);
  }, [open]);

  return (
    <div className={`model-info${open ? " is-open" : ""}`} ref={boxRef}>
      <button
        type="button"
        className="model-info-trigger"
        aria-expanded={open}
        aria-describedby="model-info-tip"
        onClick={() => setOpen((isOpen) => !isOpen)}
        onBlur={() => setOpen(false)}
        onKeyDown={(event) => { if (event.key === "Escape") setOpen(false); }}
      >
        <span className="material-symbols-outlined" aria-hidden="true">info</span>
        <span className="model-info-label">About the model</span>
      </button>
      <div id="model-info-tip" role="tooltip" className="model-info-tip">
        TabPFN model using {figures.reference_profiles.toLocaleString()} reference profiles;
        achieves {(figures.test_macro_f1 * 100).toFixed(1)}% macro F1 ({formatPercent(figures.test_accuracy)}{" "}
        accuracy) on {figures.test_users.toLocaleString()} independent test profiles.
      </div>
    </div>
  );
}

// Prediction stability (sensitivity analysis): how many of 100 slightly changed versions of the
// user's amounts (+/-2%) keep the same category.
function PredictionStabilityCard({ result }) {
  const stability = result.stability;

  if (!stability) return null;

  const behaviour = result.spending_behaviour;
  const changePercent = Math.round(stability.change * 100);
  const others = Object.entries(stability.model_counts || {})
    .filter(([category]) => category !== behaviour);

  return (
    <div className="analysis-period-card prediction-stability-card">
      <p className="analysis-period-label">Prediction Stability (Sensitivity Analysis)</p>
      <p className="prediction-stability-value">
        {Math.round(stability.stability * 100)}% stable
      </p>
      <p className="analysis-period-generated">
        {others.length === 0
          ? `The category stayed ${behaviour} for all ${stability.versions} slightly changed versions of your amounts (±${changePercent}%).`
          : `${stability.same_category} of ${stability.versions} slightly changed versions of your amounts (±${changePercent}%) stayed ${behaviour}; the others became `
            + others.map(([category, total]) => `${category} (${total})`).join(", ")
            + ". Your result is close to the border between categories, so a small change in your spending could change it."}
      </p>
    </div>
  );
}

// Downloads the one-page PDF for this saved prediction (monthly or Quick Analysis).
function ExportPredictionButton({ predictionId, month, isQuickAnalysis }) {
  const { user } = useAuth();
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState("");

  const handleExport = async () => {
    setExporting(true);
    setError("");

    try {
      const response = await fetch(
        `${API_BASE}/export/prediction?user_id=${user.user_id}&prediction_id=${predictionId}`
      );

      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error || "Could not create the PDF.");
      }

      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      // e.g. "Finlytics Spending Analysis November 2026.pdf"; a Quick Analysis has no month, so it
      // uses the day it was exported.
      link.download = isQuickAnalysis || !month
        ? `Finlytics Quick Analysis ${new Date().toISOString().slice(0, 10)}.pdf`
        : `Finlytics Spending Analysis ${formatMonthLabel(month)}.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    }

    catch (err) {
      setError(err.message);
    }

    finally {
      setExporting(false);
    }
  };

  return (
    <div className="export-prediction-row">
      {error && <span className="form-error">{error}</span>}
      <button type="button" className="card-header-link" onClick={handleExport} disabled={exporting}>
        <span className="material-symbols-outlined" aria-hidden="true">download</span>
        {exporting ? "Creating PDF..." : "Export PDF"}
      </button>
    </div>
  );
}

function AnalysisSummary({ result, month, isQuickAnalysis = false }) {
  const predictionId = result.prediction_id ?? result.database?.prediction_id ?? null;
  const behaviourMeta = BEHAVIOUR_META[result.spending_behaviour];
  const shapEntries = Object.entries(result.shap_explanation || {});

  // Each ratio exactly as the SHAP plot shows it (the backend sends the plot's own rounded
  // numbers), so the table and plain-words text never differ from the plot.
  const shapRatioText = (feature) => {
    const plotted = result.shap_feature_values?.[feature];
    return typeof plotted === "number"
      ? `${plotted.toFixed(2)}%`
      : formatPercent(result.features[feature] ?? 0);
  };

  // Plain-language reading of the SHAP values -> the model's starting point (average probability),
  // where this user ended up, and each ratio's push in everyday words, biggest effect first.
  const predictedProbability = result.probabilities?.[result.spending_behaviour] ?? null;
  const shapTotal = shapEntries.reduce((sum, [, value]) => sum + value, 0);
  const baseProbability = predictedProbability !== null ? predictedProbability - shapTotal : null;

  const shapStrength = (value) => {
    const size = Math.abs(value);
    if (size >= 0.3) return "a lot";
    if (size >= 0.1) return "somewhat";
    return "slightly";
  };

  const shapInPlainWords = [...shapEntries]
    .sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))
    .map(([feature, value]) => ({
      feature,
      value,
      raised: value >= 0,
      text: `${featureDisplayName(feature)} (${shapRatioText(feature)}) ${value >= 0 ? "raised" : "lowered"} your chance of being ${result.spending_behaviour} ${shapStrength(value)}`
    }));

  const maxAbsShap = shapEntries.length > 0
    ? Math.max(...shapEntries.map(([, value]) => Math.abs(value)), 0.0001)
    : 1;

  // Wrapped so the table can switch to a compact layout (no bar, shorter pills) when the card is
  // narrow, instead of the Impact column being cut off.
  const shapTable = (
    <div className="table-scroll-wrap shap-table-wrap">
    <table className="data-table shap-table">
      <thead>
        <tr>
          <th>Feature</th>
          <th>Value</th>
          <th>SHAP <span className="shap-table-header-long">Contribution</span></th>
          <th>Impact</th>
        </tr>
      </thead>
      <tbody>
        {/* Biggest effect first - the same order as the plot */}
        {[...shapEntries].sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).map(([feature, value]) => (
          <tr key={feature}>
            <td>
              {featureDisplayName(feature)}
            </td>
            <td>
              {shapRatioText(feature)}
            </td>
            <td>
              <div className="shap-bar-cell">
                <span className={value >= 0 ? "value-positive" : "value-negative"}>
                  {value >= 0 ? "+" : ""}{value.toFixed(4)}
                </span>
                <div className="shap-bar-track">
                  <div
                    className={`shap-bar-fill ${value >= 0 ? "shap-bar-fill-positive" : "shap-bar-fill-negative"}`}
                    style={{ width: `${(Math.abs(value) / maxAbsShap) * 100}%` }}
                  />
                </div>
              </div>
            </td>
            <td>
              <span className={`shap-impact-pill ${value >= 0 ? "shap-impact-positive" : "shap-impact-negative"}`}>
                {value >= 0 ? "↑ Increases" : "↓ Decreases"}
                <span className="shap-impact-pill-long"> chance</span>
              </span>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
    </div>
  );

  return (
    <>
      {/* =================================================
          Behaviour + Prediction Probabilities + Analysis Period
          ================================================= */}

      {predictionId && <ExportPredictionButton predictionId={predictionId} month={month} isQuickAnalysis={isQuickAnalysis} />}

      {result.plan_warning && (
        <div className="budget-plan-message budget-plan-message-warning analysis-plan-warning">
          <span className="material-symbols-outlined analysis-plan-warning-icon" aria-hidden="true">error</span>
          <span>
            {result.plan_warning.affordable_savings > 0 ? (
              <>
                After your spending ({formatCurrency(result.plan_warning.total_expenses)}), only{" "}
                {formatCurrency(result.plan_warning.affordable_savings)} of your income
                ({formatCurrency(result.plan_warning.income)}) is left, which is less than your{" "}
                {formatCurrency(result.plan_warning.desired_savings)} savings target. So this
                analysis counts your savings as {formatCurrency(result.plan_warning.affordable_savings)}.
              </>
            ) : (
              <>
                Your spending ({formatCurrency(result.plan_warning.total_expenses)}) is already more
                than your income ({formatCurrency(result.plan_warning.income)}), so there is nothing
                left for your {formatCurrency(result.plan_warning.desired_savings)} savings target.
                So this analysis counts your savings as RM0.00.
              </>
            )}
          </span>
        </div>
      )}

      <div className="analysis-header-row analysis-header-row-3col">
        <div className={`behaviour-banner analysis-behaviour-banner ${behaviourMeta.className}`}>
          <p className="analysis-behaviour-label"><BehaviourIcon behaviour={result.spending_behaviour} /> Your Spending Behaviour</p>
          <p className="analysis-behaviour-value">{result.spending_behaviour}</p>
          <p className="behaviour-banner-caption">
            {BEHAVIOUR_DESCRIPTIONS[result.spending_behaviour]}
          </p>
          {typeof result.probabilities?.[result.spending_behaviour] === "number" && (
            <p className="analysis-behaviour-confidence">
              Confidence: <strong>{formatPercent(result.probabilities[result.spending_behaviour])}</strong>
            </p>
          )}
        </div>
        <div className="analysis-period-card">
          <p className="analysis-period-label">Prediction Probabilities</p>
          <div className="probability-mini-list">
            {Object.entries(result.probabilities).map(([className, probability]) => (
              <div className="probability-mini-row" key={className}>
                <span className="probability-mini-label">
                  <BehaviourIcon behaviour={className} /> {className}
                </span>
                <div className="probability-bar-track">
                  <div
                    className={`probability-bar-fill ${BEHAVIOUR_META[className]?.className || ""}`}
                    style={{ width: `${probability * 100}%` }}
                  />
                </div>
                <span className="probability-mini-value">
                  {formatPercent(probability)}
                </span>
              </div>
            ))}
          </div>
        </div>
        <div className="analysis-period-card">
          <p className="analysis-period-label">
            <span className="section-icon-badge section-icon-badge-accent"><span className="material-symbols-outlined" aria-hidden="true">calendar_month</span></span>
            Analysis Period
          </p>
          <p className="analysis-period-month">{formatMonthLabel(month)}</p>
          <p className="analysis-period-generated">
            Generated on {formatGeneratedAt(result.created_at)}
          </p>
        </div>
      </div>
      <ModelBenchmarkInfo benchmark={result.model_benchmark} />
      <PredictionStabilityCard result={result} />

      {/* =================================================
          Where Your Money Goes
          ================================================= */}

      <MoneyBreakdown result={result} />

      {/* =================================================
          SHAP Explanation
          ================================================= */}

      {shapEntries.length > 0 && (
        <div className="result-section">
          <h3>
            Why did the system classify you as{" "}
            {result.spending_behaviour}?
          </h3>
          <p className="section-description">
            {result.shap_waterfall_png
              ? "The summary and SHAP plot below show"
              : "The summary and table below show"} how your financial information
            contributed to the spending behaviour classification
            using SHapley Additive exPlanations (SHAP), an explainable AI method.
          </p>
          <div className="shap-plain-words">
            <p className="shap-plain-words-title">In plain words</p>
            <p className="shap-plain-words-hint">The number on the right is each ratio&apos;s SHAP value, the same as {result.shap_waterfall_png ? "its bar in the plot below" : "in the table below"}.</p>
            <ul>
              {shapInPlainWords.map((item) => (
                <li key={item.feature}>
                  <span className={`material-symbols-outlined ${item.raised ? "shap-plain-up" : "shap-plain-down"}`} aria-hidden="true">
                    {item.raised ? "arrow_upward" : "arrow_downward"}
                  </span>
                  <span className="shap-plain-text">{item.text}.</span>
                  <span className={`shap-plain-value ${item.raised ? "shap-plain-up" : "shap-plain-down"}`}>
                    {item.raised ? "+" : "−"}{Math.abs(item.value).toFixed(2)}
                  </span>
                </li>
              ))}
            </ul>
            {shapInPlainWords[0] && (
              <p className="shap-plain-words-summary">
                So your <strong>{featureDisplayName(shapInPlainWords[0].feature)}</strong> was the main
                reason for your {result.spending_behaviour} result, and the recommendations below start
                with it.
              </p>
            )}
          </div>

          {result.shap_waterfall_png && (
            <figure className="shap-waterfall-figure">
              <img
                src={`data:image/png;base64,${result.shap_waterfall_png}`}
                alt={`SHAP waterfall plot showing how each ratio moved the probability of ${result.spending_behaviour}`}
              />
              <figcaption>
                <strong>How to read it:</strong> start at the bottom, which is the average
                person{baseProbability !== null && <> ({Math.round(baseProbability * 100)}% chance of
                being {result.spending_behaviour})</>}. Each bar is one of your figures (a share of your income): red bars raise
                your chance, blue bars lower it, and longer bars matter more. The top is where you end
                up{predictedProbability !== null && <> ({Math.round(predictedProbability * 100)}%)</>}.
              </figcaption>
            </figure>
          )}

          {/* The plain-words list already gives each ratio's SHAP value (same 2 decimals as the
             plot), so the table is only needed when there's no plot to show. */}
          {!result.shap_waterfall_png && shapTable}
        </div>
      )}
    </>
  );
}

export default AnalysisSummary;
