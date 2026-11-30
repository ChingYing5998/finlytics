import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";

import { apiRequest } from "../api";
import { useAuth } from "../context/useAuth";
import { formatMonthLabel, PLAN_STAGES, PLAN_EXPECTED_SECONDS } from "./aiAnalysisShared";
import AnalysisSummary from "../components/AnalysisSummary";
import RecommendationsBody from "../components/RecommendationsBody";
import PlanComparison from "../components/PlanComparison";
import AnalysisProgress from "../components/AnalysisProgress";
import "../App.css";
import LoadingSpinner from "../components/LoadingSpinner";

// The amounts Quick Analysis sends to /predict. Categories left at 0 aren't in the saved plan, so
// they start at 0 here.
const QUICK_FIELDS = [
  "Income", "Desired_Savings", "Rent", "Groceries", "Transport", "Utilities",
  "Entertainment", "Eating_Out", "Healthcare", "Education", "Insurance",
  "Loan_Repayment", "Miscellaneous"
];

const formatDate = (isoString) => {
  if (!isoString) return "—";

  const date = new Date(isoString);

  if (Number.isNaN(date.getTime())) return "—";

  return date.toLocaleDateString(undefined, {
    year: "numeric",
    month: "long",
    day: "2-digit"
  }) + " " + date.toLocaleTimeString(undefined, {
    hour: "2-digit",
    minute: "2-digit"
  });
};

function FinancialHistoryDetail() {
  const { predictionId } = useParams();
  const { user } = useAuth();
  const [detail, setDetail] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // "Predict with Suggested Plan" for a saved Quick Analysis - the same preview as on the Quick
  // Analysis page (nothing is saved).
  const [planResult, setPlanResult] = useState(null);
  const [predictingPlan, setPredictingPlan] = useState(false);
  const [planError, setPlanError] = useState("");

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch-on-mount loading pattern
    setLoading(true);
    setError("");

    apiRequest(`/financial-history/${predictionId}?user_id=${user.user_id}`)
      .then(setDetail)
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, [predictionId, user.user_id]);

  // Rebuilds the amounts the analysis was run with from its saved plan, then uses the suggested
  // amount for each category the plan reduces.
  const handlePredictPlan = async () => {
    const planInput = { user_id: user.user_id, save: false };

    for (const field of QUICK_FIELDS) planInput[field] = 0;

    planInput.Income = detail.features.Income;

    for (const item of detail.spending_plan.categories) {
      if (!(item.category in planInput)) continue;
      planInput[item.category] = item.status === "Reduce" ? item.suggested_amount : item.amount;
    }

    planInput.Desired_Savings = detail.spending_plan.savings.suggested_amount;
    setPredictingPlan(true);
    setPlanError("");

    try {
      setPlanResult(await apiRequest("/predict", {
        method: "POST",
        body: JSON.stringify(planInput)
      }));
    }
    catch (err) {
      setPlanError(err.message);
    }
    finally {
      setPredictingPlan(false);
    }
  };

  if (loading) {
    return (
      <div className="financial-history-detail-page">
        <section className="card">
          <LoadingSpinner size="page" text="Loading this analysis..." />
        </section>
      </div>
    );
  }

  if (error || !detail) {
    return (
      <div className="financial-history-detail-page">
        <section className="card">
          <h2>Financial History</h2>
          <p className="form-error">{error || "No matching record was found."}</p>
          <Link to="/financial-history" className="view-button">
            Back to Financial History
          </Link>
        </section>
      </div>
    );
  }

  // Quick Analysis results have no analysed month - show the month they were run in instead.
  const displayMonth = detail.analysed_month || detail.created_at?.slice(0, 7);

  return (
    <div className="financial-history-detail-page">
      <section className="card">
        <Link to="/financial-history" className="view-button">
          Back to Financial History
        </Link>
        <h2>Spending Analysis: {formatDate(detail.created_at)}</h2>
        {detail.analysed_month ? (
          <p className="section-description">
            Covers your transactions for{" "}
            <strong>{formatMonthLabel(detail.analysed_month)}</strong>.
          </p>
        ) : (
          <p className="section-description">
            From <strong>Quick Analysis</strong> - based on the amounts you entered, not your logged transactions.
          </p>
        )}

        <p className="section-description">
          The spending behaviour prediction and SHAP explanation are from
          the original analysis, while spending ranges and savings goals
          use your latest data.
        </p>
        <AnalysisSummary result={detail} month={displayMonth} isQuickAnalysis={!detail.analysed_month} />
        <RecommendationsBody
          result={detail}
          month={displayMonth}
          interactive={false}
          showHeader={false}
          userId={user.user_id}
          onPredictPlan={detail.analysed_month ? null : handlePredictPlan}
          predictingPlan={predictingPlan}
        />
        {predictingPlan && <AnalysisProgress stages={PLAN_STAGES} expectedSeconds={PLAN_EXPECTED_SECONDS} />}
        {planError && <p className="form-error">{planError}</p>}
      </section>
      {planResult && !detail.analysed_month && (
        <PlanComparison before={detail} after={planResult} />
      )}
    </div>
  );
}

export default FinancialHistoryDetail;
