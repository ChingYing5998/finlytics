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

// Offline benchmark of the deployed model, shown once as a static
// banner (accuracy needs a known label, so it describes the model, not
// one live prediction). The backend sends the figures it measured at
// start-up; a saved analysis reopened from History doesn't have them,
// so the notebook's results are used there.
const DEFAULT_BENCHMARK = {
  reference_profiles: 2000,
  test_macro_f1: 0.9981,
  test_accuracy: 0.9982,
  test_users: 4000
};

function ModelBenchmarkBanner({ benchmark }) {

  const figures = { ...DEFAULT_BENCHMARK, ...(benchmark || {}) };

  return (

    <div className="model-benchmark-banner">
      <span className="material-symbols-outlined model-benchmark-icon" aria-hidden="true">info</span>
      <p>
        <strong>About the model:</strong> TabPFN model using{" "}
        {figures.reference_profiles.toLocaleString()} reference profiles; achieves{" "}
        {(figures.test_macro_f1 * 100).toFixed(1)}% macro F1 ({formatPercent(figures.test_accuracy)}{" "}
        accuracy) on {figures.test_users.toLocaleString()} independent test profiles.
      </p>
    </div>

  );

}

// Prediction stability (sensitivity analysis): how many of 100 slightly
// changed versions of the user's amounts (+/-2%) keep the same
// category. Only a live prediction has it.
function PredictionStabilityCard({ result }) {

  const stability = result.stability;

  if (!stability) return null;

  const behaviour = result.spending_behaviour;
  const changePercent = Math.round(stability.change * 100);
  const others = Object.entries(stability.model_counts || {})
    .filter(([category]) => category !== behaviour);

  return (

    <div className="analysis-period-card prediction-stability-card">

      <p className="analysis-period-label">Prediction Stability</p>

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

// SHAP waterfall: starts from the base value (the model's average
// probability for this category) and adds each ratio's SHAP value to
// reach this prediction's probability. Exact SHAP values add up, so the
// base value is the probability minus the sum of the SHAP values.
// The running total can pass 100% (or 0%) part-way - each SHAP value is
// a push, and only the final total is a probability - so the chart's
// scale stretches to fit every step instead of cutting the bars off.
function ShapWaterfall({ result, entries }) {

  const behaviour = result.spending_behaviour;
  const finalProbability = result.probabilities?.[behaviour];

  if (finalProbability === undefined || entries.length === 0) return null;

  const base = finalProbability - entries.reduce((total, [, value]) => total + value, 0);
  let running = base;

  const steps = [...entries]
    .sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))
    .map(([feature, value]) => {
      const start = running;
      running += value;
      return { feature, value, start, end: running };
    });

  const points = [0, 1, base, ...steps.map((step) => step.end)];
  const low = Math.min(...points);
  const high = Math.max(...points);

  // Position on the chart as a percentage of its width
  const position = (value) => ((value - low) / (high - low)) * 100;

  // Dashed guides at 0% and 100% when the scale goes beyond them
  const guides = [
    ...(low < 0 ? [0] : []),
    ...(high > 1 ? [1] : [])
  ].map((value) => (
    <div key={value} className="shap-waterfall-guide" style={{ left: `${position(value)}%` }} />
  ));

  return (

    <div className="shap-waterfall">

      <p className="shap-waterfall-title">
        How each ratio moved the probability of {behaviour}
      </p>

      <div className="shap-waterfall-row">
        <span className="shap-waterfall-label">Average (base value)</span>
        <div className="shap-waterfall-track">
          {guides}
          <div className="shap-waterfall-marker" style={{ left: `${position(base)}%` }} />
        </div>
        <span className="shap-waterfall-value">{formatPercent(base)}</span>
      </div>

      {steps.map(({ feature, value, start, end }) => (

        <div className="shap-waterfall-row" key={feature}>
          <span className="shap-waterfall-label">{featureDisplayName(feature)}</span>
          <div className="shap-waterfall-track">
            {guides}
            <div
              className={`shap-waterfall-bar ${value >= 0 ? "shap-bar-fill-positive" : "shap-bar-fill-negative"}`}
              style={{
                left: `${position(Math.min(start, end))}%`,
                width: `${Math.max(position(Math.max(start, end)) - position(Math.min(start, end)), 0.4)}%`
              }}
            />
          </div>
          <span className={`shap-waterfall-value ${value >= 0 ? "value-positive" : "value-negative"}`}>
            {value >= 0 ? "+" : "−"}{(Math.abs(value) * 100).toFixed(1)} pts
          </span>
        </div>

      ))}

      <div className="shap-waterfall-row shap-waterfall-total">
        <span className="shap-waterfall-label">{behaviour} (this prediction)</span>
        <div className="shap-waterfall-track">
          {guides}
          <div className="shap-waterfall-marker" style={{ left: `${position(finalProbability)}%` }} />
        </div>
        <span className="shap-waterfall-value">{formatPercent(finalProbability)}</span>
      </div>

      {(high > 1 || low < 0) && (
        <p className="shap-waterfall-note">
          The dashed line marks {high > 1 ? "100%" : "0%"}. Each ratio is a push on the probability, so the
          running total can pass it part-way; the final result is always between 0% and 100%.
        </p>
      )}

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


      <ModelBenchmarkBanner benchmark={result.model_benchmark} />

      <PredictionStabilityCard result={result} />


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
            The chart and table below show how your financial information
            contributed to the spending behaviour classification
            using SHAP (Explainable AI).
          </p>

          <ShapWaterfall result={result} entries={shapEntries} />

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
