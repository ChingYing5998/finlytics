import { Link } from "react-router-dom";

import { useAuth } from "../context/useAuth";
import { useAIAnalysis } from "../context/useAIAnalysis";
import { formatMonthLabel } from "./aiAnalysisShared";
import RecommendationsBody from "../components/RecommendationsBody";
import "../App.css";


function Recommendations() {

  const { user } = useAuth();

  const { month, result, loading } = useAIAnalysis();

  if (!result) {
    return (
      <section className="card">
        <h2>💡 Personalised Financial Recommendations</h2>

        <p className="section-description">
          Run an AI Spending Analysis first to see your personalised
          recommendations and suggested plan.{" "}
          <Link to="/ai-analysis">
            Go to AI Spending Analysis →
          </Link>
        </p>
      </section>
    );
  }

  return (
    <section className="card">

      <div className="recommendations-header-row">

        <div>
          <h2>💡 Personalised Financial Recommendations</h2>
          <p className="section-description">
            Based on your spending behaviour analysis for{" "}
            {formatMonthLabel(result.month || month)}, here are some
            simple and practical recommendations.
          </p>
        </div>

        <Link to="/ai-analysis" className="predict-button secondary-button recommendations-back-button">
          ← Back to AI Analysis
        </Link>

      </div>

      <RecommendationsBody
        result={result}
        month={result.month || month}
        loading={loading}
        userId={user.user_id}
      />

    </section>
  );
}

export default Recommendations;
