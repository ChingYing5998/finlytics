import { useState } from "react";

import { apiRequest } from "../api";
import { useAuth } from "../context/useAuth";
import CurrencyField from "../components/CurrencyField";
import AnalysisSummary from "../components/AnalysisSummary";
import RecommendationsBody from "../components/RecommendationsBody";
import PlanComparison from "../components/PlanComparison";
import AnalysisProgress from "../components/AnalysisProgress";
import { PLAN_STAGES, PLAN_EXPECTED_SECONDS } from "./aiAnalysisShared";
import "../App.css";


const QUICK_STAGES = [
  "Reading your amounts…",
  "Calculating your spending ratios…",
  "Running the spending behaviour model…",
  "Preparing your explanation…",
  "Checking how stable your result is…"
];



// The amounts the model needs (Feature Set E). The backend turns them into the three model
// features (Savings_Rate, Expense_Ratio, Essential_Spending_Ratio) in preprocessing.py.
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
  { key: "Miscellaneous", label: "Other Spending (e.g. gifts, haircuts)" }
];

const EMPTY_FORM = Object.fromEntries(FIELDS.map((field) => [field.key, ""]));

const currentMonth = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
};


function QuickAnalysis() {

  const { user } = useAuth();

  const [form, setForm] = useState(EMPTY_FORM);
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  // The amounts the shown result was predicted from, and the what-if result for the suggested plan
  // built from them.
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

      const data = await apiRequest("/predict", {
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

  // Same amounts, but categories the plan reduces use their suggested amount and the savings
  // target includes the money redirected to it.
  const handlePredictPlan = async () => {

    const planInput = { ...submittedInput, save: false };

    for (const item of result.spending_plan.categories) {
      if (item.status === "Reduce") planInput[item.category] = item.suggested_amount;
    }

    planInput.Desired_Savings = result.spending_plan.savings.suggested_amount;

    setPredictingPlan(true);
    setError("");

    try {

      const data = await apiRequest("/predict", {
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


  return (

    <div>

      <div className="dashboard-header">
        <div>
          <h1 className="dashboard-title">Quick Analysis</h1>
          <p className="dashboard-header-sub">
            Enter your monthly amounts to predict your spending behaviour and get personalised recommendations.
          </p>
        </div>
      </div>

      <section className="card">

        <form onSubmit={handleSubmit}>

          <div className="quick-analysis-grid">
            {FIELDS.map((field) => (
              <CurrencyField
                key={field.key}
                id={field.key}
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
              {loading ? "Analysing..." : "Predict My Spending Behaviour"}
            </button>
            <button type="button" className="quick-analysis-reset" onClick={handleReset} disabled={loading}>
              Clear
            </button>
          </div>

          {loading && <AnalysisProgress stages={QUICK_STAGES} />}

        </form>

      </section>

      {result && (

        <section className="card">

          <AnalysisSummary result={result} month={currentMonth()} isQuickAnalysis />

          <RecommendationsBody
            result={result}
            month={currentMonth()}
            interactive={false}
            showHeader={false}
            userId={user.user_id}
            onPredictPlan={handlePredictPlan}
            predictingPlan={predictingPlan}
          />

          {predictingPlan && <AnalysisProgress stages={PLAN_STAGES} expectedSeconds={PLAN_EXPECTED_SECONDS} />}

        </section>

      )}

      {result && planResult && (
        <PlanComparison
          before={result}
          after={planResult}
        />
      )}

    </div>

  );

}

export default QuickAnalysis;
