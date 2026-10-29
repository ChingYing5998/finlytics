import MoneyBreakdown from "./MoneyBreakdown";
import {
  BEHAVIOUR_META,
  featureDisplayName,
  formatPercent,
  formatMonthLabel
} from "../pages/aiAnalysisShared";

// Shared by AIAnalysis (a live result) and FinancialHistoryDetail (a
// past one, rebuilt from stored data) - both hand this the same
// shaped `result`, so the behaviour classification, probabilities,
// financial summary and SHAP explanation always read identically in
// both places instead of two hand-maintained copies drifting apart.
//
// `month` is passed separately rather than read off result.month -
// after "Try Suggested Plan" re-runs the hypothetical prediction via
// /predict, the response has no month field, so callers fall back to
// whatever month they were already showing.
//
// Miscellaneous/custom-category spending (Healthcare, Education, a
// user-created category) isn't itemized here - it's covered in the
// Spending Categories section on Recommendations instead, which is
// the only place that can name which categories it actually came from.

const BEHAVIOUR_DESCRIPTIONS = {
  Healthy: "You are generally managing your spending well. Keep up your good financial habits!",
  Moderate: "Your spending is reasonable, but there's room to tighten a few areas.",
  Unhealthy: "Your spending pattern may need attention - see the recommendations below."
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

// Accuracy of this prediction (from the backend's check on 100 slightly
// changed versions of the user's amounts) next to the deployed model's
// train and test accuracy. Only a live prediction has it - a saved
// analysis reopened later doesn't, so the card is hidden then.
const ACCURACY_TOLERANCE_POINTS = 5;

function PredictionAccuracyCard({ result }) {

  const accuracy = result.user_case_accuracy ?? result.prediction_accuracy;

  if (accuracy === null || accuracy === undefined) return null;

  const baselines = [
    ["Train accuracy", result.original_train_accuracy],
    ["Test accuracy", result.original_test_accuracy]
  ].filter(([, value]) => value !== null && value !== undefined);

  const withinTolerance = baselines.every(
    ([, value]) => Math.abs(accuracy - value) * 100 <= ACCURACY_TOLERANCE_POINTS
  );

  return (

    <div className="analysis-period-card prediction-accuracy-card">

      <p className="analysis-period-label">Prediction Accuracy</p>

      <div className="prediction-accuracy-grid">

        <div>
          <p className="prediction-accuracy-value">{formatPercent(accuracy)}</p>
          <p className="analysis-period-generated">This prediction</p>
        </div>

        {baselines.map(([label, value]) => (
          <div key={label}>
            <p className="prediction-accuracy-value prediction-accuracy-baseline">{formatPercent(value)}</p>
            <p className="analysis-period-generated">Model {label.toLowerCase()}</p>
          </div>
        ))}

      </div>

      {baselines.length > 0 && (
        <p className={`prediction-accuracy-status ${withinTolerance ? "value-positive" : "value-negative"}`}>
          {withinTolerance
            ? `Within ±${ACCURACY_TOLERANCE_POINTS} percentage points of the model's train and test accuracy`
            : `Not within ±${ACCURACY_TOLERANCE_POINTS} percentage points of the model's accuracy - please check your amounts`}
        </p>
      )}

      <p className="analysis-period-generated">
        {result.user_case_accuracy !== null && result.user_case_accuracy !== undefined
          ? "Checked on 100 slightly changed versions of your amounts against their correct spending groups."
          : "Checked against your correct spending group."}
      </p>

    </div>

  );

}

function AnalysisSummary({ result, month }) {

  const behaviourMeta = BEHAVIOUR_META[result.spending_behaviour];

  const shapEntries = Object.entries(result.shap_explanation || {});

  const maxAbsShap = shapEntries.length > 0
    ? Math.max(...shapEntries.map(([, value]) => Math.abs(value)), 0.0001)
    : 1;

  return (

    <>

      {/* =================================================
          Behaviour + Prediction Probabilities + Analysis Period
          ================================================= */}

      <div className="analysis-header-row analysis-header-row-3col">

        <div className={`behaviour-banner analysis-behaviour-banner ${behaviourMeta.className}`}>

          <p className="analysis-behaviour-label">{behaviourMeta.icon} Your Spending Behaviour</p>

          <p className="analysis-behaviour-value">{result.spending_behaviour}</p>

          <p className="behaviour-banner-caption">
            {BEHAVIOUR_DESCRIPTIONS[result.spending_behaviour]}
          </p>

        </div>

        <div className="analysis-period-card">

          <p className="analysis-period-label">Prediction Probabilities</p>

          <div className="probability-mini-list">

            {Object.entries(result.probabilities).map(([className, probability]) => (

              <div className="probability-mini-row" key={className}>

                <span className="probability-mini-label">
                  {BEHAVIOUR_META[className]?.icon} {className}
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
            <span className="section-icon-badge section-icon-badge-accent">📅</span>
            Analysis Period
          </p>

          <p className="analysis-period-month">{formatMonthLabel(month)}</p>

          <p className="analysis-period-generated">
            Generated on {formatGeneratedAt(result.created_at)}
          </p>

        </div>

      </div>


      <PredictionAccuracyCard result={result} />


      {/* =================================================
          How Your Analysis Works
          ================================================= */}

      <details className="how-it-works">

        <summary>🔍 How Your Analysis Works</summary>

        <p className="section-description how-it-works-flow">
          Your financial data → feature calculation → spending
          behaviour model → Healthy / Moderate / Unhealthy
          classification → SHAP explanation → personalised
          recommendations.
        </p>

        <p className="section-description">
          <strong>Model:</strong> Supervised spending behaviour
          classifier &nbsp;·&nbsp; <strong>Explainability:</strong>{" "}
          SHAP &nbsp;·&nbsp; <strong>Analysis period:</strong>{" "}
          {formatMonthLabel(month)}
        </p>

      </details>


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
            The table below shows how your financial information
            contributed to the spending behaviour classification
            using SHAP (Explainable AI).
          </p>

          <table className="data-table shap-table">

            <thead>

              <tr>
                <th>Feature</th>
                <th>Value</th>
                <th>SHAP Contribution</th>
                <th>Impact</th>
              </tr>

            </thead>

            <tbody>

              {shapEntries.map(([feature, value]) => (

                <tr key={feature}>

                  <td>
                    {featureDisplayName(feature)}
                  </td>

                  <td>
                    {formatPercent(result.features[feature] ?? 0)}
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
                      {value >= 0 ? "↑ Increases chance" : "↓ Decreases chance"}
                    </span>
                  </td>

                </tr>

              ))}

            </tbody>

          </table>

          {result.explanation_text && (
            <p className="explanation-text">
              {result.explanation_text}
            </p>
          )}

        </div>

      )}

    </>

  );

}

export default AnalysisSummary;
