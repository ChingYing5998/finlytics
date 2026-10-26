import {
  BEHAVIOUR_META,
  featureDisplayName,
  formatCurrency,
  formatPercent,
  formatPercent1,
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

// Feature Set C is the main model. Feature Set E (comparison model,
// Quick Analysis E page) counts every expense column, so its expense
// and essential ratios have their own keys and labels.
const FEATURE_SET_FIELDS = {
  C: {
    expense: "Expense_Ratio",
    essential: "Essential_Spending_Ratio",
    total: "Total_Expenses",
    expenseLabel: "Expense Ratio",
    essentialLabel: "Essential Spending Ratio",
    expenseCaption: "Portion of income spent",
    essentialCaption: "Portion of expenses on essentials (rent, groceries, etc.)"
  },
  E: {
    expense: "Expense_Ratio_All",
    essential: "Essential_Spending_Ratio_All",
    total: "Total_Expenses_All",
    expenseLabel: "Expense Ratio (all expenses)",
    essentialLabel: "Essential Spending Ratio (needs + commitments)",
    expenseCaption: "Portion of income spent, including fixed commitments",
    essentialCaption: "Portion of income on needs, loans, insurance, healthcare and education"
  }
};

const keyIndicatorTiles = (fields) => [
  {
    feature: "Savings_Rate", icon: "💰", label: "Savings Rate",
    caption: "Portion of income saved", toneClass: "overview-tile-success"
  },
  {
    feature: fields.expense, icon: "📉", label: fields.expenseLabel,
    caption: fields.expenseCaption, toneClass: "overview-tile-danger"
  },
  {
    feature: fields.essential, icon: "🏷️", label: fields.essentialLabel,
    caption: fields.essentialCaption, toneClass: "overview-tile-accent"
  }
];

function AnalysisSummary({ result, month, featureSet = "C" }) {

  const fields = FEATURE_SET_FIELDS[featureSet];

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
          Key Financial Indicators
          ================================================= */}

      <div className="result-section">

        <h3>
          Key Financial Indicators
        </h3>

        <p className="section-description">
          These indicators are calculated based on your income and
          expenses for {formatMonthLabel(month)}.
        </p>

        <div className="recommendations-overview-grid">

          {keyIndicatorTiles(fields).map((tile) => (

            <div className={`overview-tile ${tile.toneClass}`} key={tile.feature}>
              <span className="overview-tile-icon">{tile.icon}</span>
              <span className="overview-tile-value">{formatPercent1(result.features[tile.feature])}</span>
              <span className="overview-tile-label">{tile.label}</span>
              <p className="overview-tile-caption">{tile.caption}</p>
            </div>

          ))}

          <div className="overview-tile overview-tile-warning">
            <span className="overview-tile-icon">💳</span>
            <span className="overview-tile-value">{formatCurrency(result.features[fields.total])}</span>
            <span className="overview-tile-label">Total Expenses</span>
            <p className="overview-tile-caption">Total income-funded expenses this month</p>
          </div>

        </div>

      </div>


      {/* =================================================
          Financial Summary
          ================================================= */}

      <div className="result-section">

        <h3>
          Your Financial Summary ({formatMonthLabel(month)})
        </h3>

        <p className="section-description">
          A summary of your key financial information used for the analysis.
        </p>

        <div className="financial-summary-columns">

          <ul className="metric-row-list">

            <li className="metric-row">
              <span className="section-icon-badge section-icon-badge-success">💰</span>
              <span className="metric-row-label">Monthly Income</span>
              <span className="metric-row-value">{formatCurrency(result.features.Income)}</span>
            </li>

            <li className="metric-row">
              <span className="section-icon-badge section-icon-badge-warning">🪙</span>
              <span className="metric-row-label">Desired Savings</span>
              <span className="metric-row-value">{formatCurrency(result.features.Desired_Savings)}</span>
            </li>

            <li className="metric-row">
              <span className="section-icon-badge section-icon-badge-accent">📈</span>
              <span className="metric-row-label">Desired Savings Rate</span>
              <span className="metric-row-value">{formatPercent1(result.features.Savings_Rate)}</span>
            </li>

          </ul>

          <ul className="metric-row-list">

            <li className="metric-row">
              <span className="section-icon-badge section-icon-badge-warning">📉</span>
              <span className="metric-row-label">{fields.expenseLabel}</span>
              <span className="metric-row-value">{formatPercent1(result.features[fields.expense])}</span>
            </li>

            <li className="metric-row">
              <span className="section-icon-badge section-icon-badge-accent">🏷️</span>
              <span className="metric-row-label">{fields.essentialLabel}</span>
              <span className="metric-row-value">{formatPercent1(result.features[fields.essential])}</span>
            </li>

            <li className="metric-row">
              <span className="section-icon-badge section-icon-badge-success">💳</span>
              <span className="metric-row-label">Total Expenses</span>
              <span className="metric-row-value">{formatCurrency(result.features[fields.total])}</span>
            </li>

          </ul>

        </div>

      </div>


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
