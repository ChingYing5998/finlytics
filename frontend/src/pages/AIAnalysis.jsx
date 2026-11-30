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
    previous,
    loading,
    checkingExisting,
    error,
    handleAnalyse
  } = useAIAnalysis();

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
        <AnalysisPreviewPanel userId={user.user_id} month={month} />
        {checkingExisting ? (
          <p className="section-description">Checking for an existing analysis...</p>
        ) : result ? (
          <>
            <p className="section-description analysed-note">
              <span className="material-symbols-outlined" aria-hidden="true">check_circle</span>
              Analysed with your latest data on {formatFullDateTime(result.created_at)}.
            </p>
            <p className="section-description">
              Changed your income or expenses since? Analyse again to update your results.
            </p>
            <button
              type="button"
              className="predict-button predict-button--compact secondary-button"
              onClick={handleAnalyse}
              disabled={loading}
            >
              {loading ? "Analysing..." : "Analyse Again"}
            </button>
          </>
        ) : (
          <>
            {previous ? (
              <p className="section-description analysed-note analysed-note-previous">
                <span className="material-symbols-outlined" aria-hidden="true">history</span>
                <span>
                  You last analysed {formatMonthLabel(month)} on {formatFullDateTime(previous.createdAt)}.
                  {" "}Your income or expenses may have changed since, so analyse again for
                  up-to-date results.{" "}
                  <Link to={`/financial-history/${previous.predictionId}`} className="analysed-note-link">
                    View last result
                  </Link>
                </span>
              </p>
            ) : (
              <p className="section-description">
                When you&apos;re ready, analyse your {formatMonthLabel(month)} spending.
              </p>
            )}
            <button
              type="button"
              className="predict-button"
              onClick={handleAnalyse}
              disabled={loading}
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
            <Link to="/expenses" className="predict-button predict-button--compact analysis-notice-button">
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
