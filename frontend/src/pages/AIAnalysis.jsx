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
    checkingExisting,
    error,
    handleAnalyse
  } = useAIAnalysis();


  return (

    <div className="ai-analysis-page">

      {/* =====================================================
          Analyse Trigger
          ===================================================== */}

      <section className="card">

        <h2>
          Spending Behaviour Analysis
        </h2>

        <MonthNav month={month} onChange={handleMonthChange} />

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
              {formatMonthLabel(month)} has already been analysed.
              <br />
              Analysed on: {formatFullDateTime(result.created_at)}
            </p>

            <p className="section-description">
              New transactions added after the last analysis? Re-analyse to update your results.
            </p>

            <button
              type="button"
              className="predict-button predict-button--compact secondary-button"
              onClick={handleAnalyse}
              disabled={loading}
            >
              {loading ? "Analysing..." : "Re-analyse My Spending"}
            </button>

          </>

        ) : (

          <>

            <p className="section-description">
              Your {formatMonthLabel(month)} spending data is ready for analysis.
            </p>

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

        <section className="card error-card">

          <h2>
            Error
          </h2>

          <p>
            {error}
          </p>

          {error.includes("No income has been logged") && (

            <p className="section-description">
              <Link to="/expenses">
                Log some income for {formatMonthLabel(month)} →
              </Link>
            </p>

          )}

        </section>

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
