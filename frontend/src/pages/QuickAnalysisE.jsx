import { useState } from "react";

import { apiRequest } from "../api";
import { useAuth } from "../context/useAuth";
import CurrencyField from "../components/CurrencyField";
import AnalysisSummary from "../components/AnalysisSummary";
import RecommendationsBody from "../components/RecommendationsBody";
import PlanComparison from "../components/PlanComparison";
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
  { key: "Miscellaneous", label: "Other spending (optional, e.g. gifts, haircuts)" }
];

// The recommendation cards link each card to the Feature Set C SHAP
// features, so the E features are mapped onto their C equivalents.
const E_TO_C_FEATURE = {
  Savings_Rate: "Savings_Rate",
  Expense_Ratio_All: "Expense_Ratio",
  Essential_Spending_Ratio_All: "Essential_Spending_Ratio"
};

const currentMonth = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
};

const EMPTY_FORM = Object.fromEntries(FIELDS.map((field) => [field.key, ""]));


function QuickAnalysisE() {

  const { user } = useAuth();

  const [form, setForm] = useState(EMPTY_FORM);
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  // The amounts the shown result was predicted from, and the what-if
  // result for the suggested plan built from them
  const [submittedInput, setSubmittedInput] = useState(null);
  const [planResult, setPlanResult] = useState(null);
  const [predictingPlan, setPredictingPlan] = useState(false);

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
    setPlanResult(null);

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
      setSubmittedInput(body);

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
    setPlanResult(null);
    setError("");
  };

  // Same amounts, but categories the plan reduces use their suggested
  // amount and the savings target includes the money redirected to it.
  const handlePredictPlan = async () => {

    const planInput = { ...submittedInput, save: false };

    for (const item of result.spending_plan.categories) {
      if (item.status === "Reduce") planInput[item.category] = item.suggested_amount;
    }

    planInput.Desired_Savings = result.spending_plan.savings.suggested_amount;

    setPredictingPlan(true);
    setError("");

    try {

      const data = await apiRequest("/predict-e", {
        method: "POST",
        body: JSON.stringify(planInput)
      });

      setPlanResult(data);

    }

    catch (err) {

      setError(err.message);

    }

    finally {

      setPredictingPlan(false);

    }

  };

  const recommendationResult = result && {
    ...result,
    top_shap_feature: E_TO_C_FEATURE[result.top_shap_feature],
    features: {
      ...result.features,
      Expense_Ratio: result.features.Expense_Ratio_All,
      Essential_Spending_Ratio: result.features.Essential_Spending_Ratio_All
    }
  };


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

        <section className="card">

          <AnalysisSummary result={result} month={currentMonth()} featureSet="E" />

          <RecommendationsBody
            result={recommendationResult}
            month={currentMonth()}
            interactive={false}
            showHeader={false}
            userId={user.user_id}
            onPredictPlan={handlePredictPlan}
            predictingPlan={predictingPlan}
          />

        </section>

      )}

      {result && planResult && (
        <PlanComparison
          before={result}
          after={planResult}
          featureSet="E"
          userId={user.user_id}
          month={currentMonth()}
        />
      )}

    </div>

  );

}

export default QuickAnalysisE;
