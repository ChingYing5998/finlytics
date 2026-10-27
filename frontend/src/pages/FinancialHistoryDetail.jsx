import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";

import { apiRequest } from "../api";
import { useAuth } from "../context/useAuth";
import { formatMonthLabel } from "./aiAnalysisShared";
import AnalysisSummary from "../components/AnalysisSummary";
import RecommendationsBody from "../components/RecommendationsBody";
import "../App.css";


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

  useEffect(() => {

    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch-on-mount loading pattern
    setLoading(true);
    setError("");

    apiRequest(`/financial-history/${predictionId}?user_id=${user.user_id}`)
      .then(setDetail)
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));

  }, [predictionId, user.user_id]);


  if (loading) {

    return (

      <div className="financial-history-detail-page">
        <section className="card">
          <p className="section-description">Loading...</p>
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
            ← Back to Financial History
          </Link>

        </section>

      </div>

    );

  }

  // Quick Analysis results have no analysed month - show the month
  // they were run in instead
  const displayMonth = detail.analysed_month || detail.created_at?.slice(0, 7);

  return (

    <div className="financial-history-detail-page">

      <section className="card">

        <Link to="/financial-history" className="view-button">
          ← Back to Financial History
        </Link>

        <h2>Spending Analysis — {formatDate(detail.created_at)}</h2>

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
          This is a read-only look back at what was recorded at the time -
          it isn't re-run against today's model, so the behaviour and SHAP
          figures below reflect what was actually predicted then.
          Spending category rules and savings goals reflect today's data,
          the same as a live analysis.
        </p>

        <AnalysisSummary result={detail} month={displayMonth} />

        <RecommendationsBody
          result={detail}
          month={displayMonth}
          interactive={false}
          showHeader={false}
          userId={user.user_id}
        />

      </section>

    </div>

  );

}

export default FinancialHistoryDetail;
