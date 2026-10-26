import { useState } from "react";

import { apiRequest } from "../api";
import { useAuth } from "../context/useAuth";
import CurrencyField from "../components/CurrencyField";
import "../App.css";


// Feature Set E uses every expense column in the dataset, so it needs
// five more amounts than the main Quick Analysis (Feature Set C).
const FIELDS = [
  { key: "Income", label: "Monthly Income" },
  { key: "Desired_Savings", label: "Desired Monthly Savings" },
  { key: "Rent", label: "Rent" },
  { key: "Groceries", label: "Groceries" },
  { key: "Transport", label: "Transport" },
  { key: "Utilities", label: "Utilities" },
  { key: "Entertainment", label: "Entertainment" },
  { key: "Eating_Out", label: "Eating Out" },
  { key: "Healthcare", label: "Healthcare" },
  { key: "Education", label: "Education" },
  { key: "Insurance", label: "Insurance" },
  { key: "Loan_Repayment", label: "Loan Repayment" },
  { key: "Miscellaneous", label: "Miscellaneous" }
];

const FEATURE_LABELS = {
  Savings_Rate: "Desired Savings Rate",
  Expense_Ratio_All: "Expense Ratio (all expenses)",
  Essential_Spending_Ratio_All: "Essential Spending Ratio (needs + commitments)"
};

const BADGE_CLASS = {
  Healthy: "badge-healthy",
  Moderate: "badge-moderate",
  Unhealthy: "badge-unhealthy"
};

const EMPTY_FORM = Object.fromEntries(FIELDS.map((field) => [field.key, ""]));

const percent = (value) => `${(value * 100).toFixed(1)}%`;


function QuickAnalysisE() {

  const { user } = useAuth();

  const [form, setForm] = useState(EMPTY_FORM);
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const handleChange = (event) => {
    setForm({ ...form, [event.target.name]: event.target.value });
  };

  const handleSubmit = async (event) => {

    event.preventDefault();

    if (Number(form.Income) <= 0) {
      setError("Please enter a monthly income greater than 0.");
      return;
    }

    setLoading(true);
    setError("");
    setResult(null);

    try {

      const body = { user_id: user.user_id };

      for (const field of FIELDS) {
        body[field.key] = Number(form[field.key]) || 0;
      }

      const data = await apiRequest("/predict-e", {
        method: "POST",
        body: JSON.stringify(body)
      });

      setResult(data);

    }

    catch (err) {

      setError(err.message);

    }

    finally {

      setLoading(false);

    }

  };

  const handleReset = () => {
    setForm(EMPTY_FORM);
    setResult(null);
    setError("");
  };

  const shapRows = result
    ? Object.entries(result.shap_explanation).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))
    : [];


  return (

    <div>

      <div className="dashboard-header">
        <div>
          <h1 className="dashboard-title">Quick Analysis (Feature Set E)</h1>
          <p className="dashboard-header-sub">
            Comparison model that also counts healthcare, education, insurance, loan repayments and
            miscellaneous spending. Results are not saved to your history.
          </p>
        </div>
      </div>

      <section className="card">

        <form onSubmit={handleSubmit}>

          <div className="quick-analysis-grid">
            {FIELDS.map((field) => (
              <CurrencyField
                key={field.key}
                id={`e-${field.key}`}
                name={field.key}
                label={field.label}
                value={form[field.key]}
                onChange={handleChange}
                required={field.key === "Income"}
              />
            ))}
          </div>

          {error && <p className="form-error">{error}</p>}

          <div className="quick-analysis-actions">
            <button type="submit" className="predict-button" disabled={loading}>
              {loading ? "Analysing..." : "Predict with Feature Set E"}
            </button>
            <button type="button" className="quick-analysis-reset" onClick={handleReset} disabled={loading}>
              Clear
            </button>
          </div>

        </form>

      </section>

      {result && (

        <>

          <section className="card">

            <h2>
              <span className="section-icon-badge section-icon-badge-accent">
                <span className="material-symbols-outlined" aria-hidden="true">analytics</span>
              </span>
              Result
            </h2>

            <p className="quick-analysis-e-result">
              Spending behaviour:{" "}
              <span className={`status-badge ${BADGE_CLASS[result.spending_behaviour] || ""}`}>
                {result.spending_behaviour}
              </span>
            </p>

            <div className="table-scroll-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Group</th>
                    <th>Probability</th>
                  </tr>
                </thead>
                <tbody>
                  {Object.entries(result.probabilities).map(([group, probability]) => (
                    <tr key={group}>
                      <td>{group}</td>
                      <td>{percent(probability)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="table-scroll-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Your ratios</th>
                    <th>Value</th>
                  </tr>
                </thead>
                <tbody>
                  <tr><td>Desired Savings Rate</td><td>{percent(result.features.Savings_Rate)}</td></tr>
                  <tr><td>Expense Ratio (all expenses)</td><td>{percent(result.features.Expense_Ratio_All)}</td></tr>
                  <tr><td>Essential Spending Ratio (needs + commitments)</td><td>{percent(result.features.Essential_Spending_Ratio_All)}</td></tr>
                  <tr><td>Fixed commitments (insurance + loan)</td><td>{percent(result.features.Commitment_Ratio)}</td></tr>
                  <tr><td>Wants (entertainment + eating out)</td><td>{percent(result.features.Lifestyle_Ratio)}</td></tr>
                </tbody>
              </table>
            </div>

          </section>

          <section className="card">

            <h2>
              <span className="section-icon-badge section-icon-badge-accent">
                <span className="material-symbols-outlined" aria-hidden="true">info</span>
              </span>
              Why this result (SHAP)
            </h2>

            <p className="section-description">
              Positive values pushed the prediction towards {result.spending_behaviour}; negative values pushed it away.
            </p>

            <div className="table-scroll-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Feature</th>
                    <th>SHAP value</th>
                  </tr>
                </thead>
                <tbody>
                  {shapRows.map(([feature, value]) => (
                    <tr key={feature} className={feature === result.top_shap_feature ? "how-it-works-selected" : ""}>
                      <td>
                        {FEATURE_LABELS[feature] || feature}
                        {feature === result.top_shap_feature && " (strongest factor)"}
                      </td>
                      <td>{value >= 0 ? "+" : ""}{value.toFixed(3)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

          </section>

          <section className="card">

            <h2>
              <span className="section-icon-badge section-icon-badge-accent">
                <span className="material-symbols-outlined" aria-hidden="true">lightbulb</span>
              </span>
              Recommendations
            </h2>

            <ul className="how-it-works-list">
              {result.recommendations.map((text) => (
                <li key={text}>{text}</li>
              ))}
            </ul>

          </section>

        </>

      )}

    </div>

  );

}

export default QuickAnalysisE;
