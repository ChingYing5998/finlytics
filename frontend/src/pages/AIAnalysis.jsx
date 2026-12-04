import { useEffect, useState } from "react";
import { Link } from "react-router-dom";

import { useAuth } from "../context/useAuth";
import { useAIAnalysis } from "../context/useAIAnalysis";
import { formatMonthLabel, formatFullDateTime } from "./aiAnalysisShared";
import AnalysisProgress from "../components/AnalysisProgress";
import AnalysisPreviewPanel from "../components/AnalysisPreviewPanel";
import AnalysisSummary from "../components/AnalysisSummary";
import RecommendationsBody from "../components/RecommendationsBody";
import MonthNav from "../components/MonthNav";
import "../App.css";

function AIAnalysis() {
  const { user } = useAuth();

  const {
    month,
    handleMonthChange,
    result,
    loading,
    error,
    handleAnalyse
  } = useAIAnalysis();

  // What the selected month has (from the preview panel). Analyse stays off until there is both
  // income and at least one expense, since an empty month would give a misleading result.
  const [readiness, setReadiness] = useState(null);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset while the new month loads
    setReadiness(null);
  }, [month]);

  const canAnalyse = readiness !== null && readiness.hasIncome && readiness.hasExpenses;

  return (
    <div className="ai-analysis-page">
      {/* Page header - same style as Quick Analysis and the other pages */}
      <div className="dashboard-header">
        <div className="dashboard-header-top">
          <div>
            <h1 className="dashboard-title">Monthly Analysis</h1>
            <p className="dashboard-header-sub">
              Analyse the income and expenses you recorded in a month to see your spending behaviour and get personalised recommendations.
            </p>
          </div>
          <div className="dashboard-header-controls">
            <MonthNav month={month} onChange={handleMonthChange} />
          </div>
        </div>
      </div>

      {/* =====================================================
          Analyse Trigger
          ===================================================== */}

      <section className="card">
        <p className="section-description">
          Pulls the Income and Expense transactions you've already
          logged for {formatMonthLabel(month)}, plus your savings
          goal, and runs them through the spending behaviour model.
        </p>
        <AnalysisPreviewPanel userId={user.user_id} month={month} onReadinessChange={setReadiness} />
        {result ? (
          <p className="section-description analysed-note">
            <span className="material-symbols-outlined" aria-hidden="true">check_circle</span>
            Analysed on {formatFullDateTime(result.created_at)}. This result is saved in{" "}
            <Link to="/financial-history" className="analysed-note-link">Financial History</Link>.
          </p>
        ) : (
          <>
            {readiness && !canAnalyse ? (
              <div className="analysis-missing-data">
                <p className="analysis-missing-data-title">
                  <span className="material-symbols-outlined" aria-hidden="true">info</span>
                  {formatMonthLabel(month)} can&apos;t be analysed yet
                </p>
                <ul>
                  {!readiness.hasIncome && (
                    <li>No income logged. <Link to={`/expenses?month=${month}&type=Income`}>Log this month&apos;s income</Link></li>
                  )}
                  {!readiness.hasExpenses && (
                    <li>No expenses logged. <Link to={`/expenses?month=${month}`}>Add this month&apos;s expenses</Link></li>
                  )}
                </ul>
              </div>
            ) : (
              <p className="section-description">
                When you&apos;re ready, analyse your {formatMonthLabel(month)} spending.
              </p>
            )}
            <button
              type="button"
              className="predict-button"
              onClick={handleAnalyse}
              disabled={loading || !canAnalyse}
            >
              {loading ? "Analysing..." : "Analyse My Spending"}
            </button>
          </>
        )}

        {loading && <AnalysisProgress />}
      </section>

      {/* =====================================================
          Error Message
          ===================================================== */}

      {error && (
        error.includes("No income has been logged") ? (
          // Missing income is something the user can fix, so it's shown as a friendly next step
          // rather than an error.
          <section className="card analysis-notice">
            <span className="analysis-notice-icon">
              <span className="material-symbols-outlined" aria-hidden="true">payments</span>
            </span>
            <div className="analysis-notice-body">
              <p className="analysis-notice-title">No income logged for {formatMonthLabel(month)}</p>
              <p className="analysis-notice-text">
                The analysis compares your spending with your income, so add this month&apos;s
                income first. You can also turn on Recurring Income in Settings so it&apos;s added
                automatically every month.
              </p>
            </div>
            <Link to={`/expenses?month=${month}&type=Income`} className="predict-button predict-button--compact analysis-notice-button">
              Log Income
            </Link>
          </section>
        ) : (
          <section className="card analysis-notice analysis-notice-error">
            <span className="analysis-notice-icon">
              <span className="material-symbols-outlined" aria-hidden="true">error</span>
            </span>
            <div className="analysis-notice-body">
              <p className="analysis-notice-title">The analysis could not be completed</p>
              <p className="analysis-notice-text">{error}</p>
            </div>
          </section>
        )
      )}

      {/* =====================================================
          Prediction Result
          ===================================================== */}

      {result && (
        <section className="card">
          <AnalysisSummary result={result} month={result.month || month} />
          <RecommendationsBody
            result={result}
            month={result.month || month}
            loading={loading}
            interactive
            showHeader={false}
            userId={user.user_id}
          />
        </section>
      )}
    </div>
  );
}

export default AIAnalysis;
