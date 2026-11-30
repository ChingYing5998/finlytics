import { useEffect, useState } from "react";

import { apiRequest } from "../api";
import { useAuth } from "./useAuth";
import { AIAnalysisContext } from "./aiAnalysisContextValue";

// Date/toISOString converts to UTC, which can land on the wrong side of a month boundary in any
// timezone ahead or behind UTC.
const currentMonth = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
};

export function AIAnalysisProvider({ children }) {
  const { user } = useAuth();

  // ==========================================================
  // Month Being Analysed
  // ==========================================================

  const [month, setMonth] = useState(currentMonth());

  const handleMonthChange = (newMonth) => {
    setMonth(newMonth);
    setError("");
  };

  // ==========================================================
  // Prediction Result
  // ==========================================================

  const [result, setResult] = useState(null);

  // ==========================================================
  // Loading State
  // ==========================================================

  const [loading, setLoading] = useState(false);

  // ==========================================================
  // Error Message
  // ==========================================================

  const [error, setError] = useState("");

  // ==========================================================
  // Last Saved Analysis For This Month
  // ==========================================================
  // Only its date and id are shown (with a link to Financial History), not the old result itself:
  // the user may have changed their income or expenses since, so a result is only shown after they
  // press Analyse, and always uses their latest data.

  const [checkingExisting, setCheckingExisting] = useState(true);
  const [previous, setPrevious] = useState(null);

  useEffect(() => {
    let cancelled = false;

    // eslint-disable-next-line react-hooks/set-state-in-effect -- standard fetch-on-month-change loading pattern
    setCheckingExisting(true);
    setResult(null);
    setPrevious(null);
    setError("");

    apiRequest(`/assessment-for-month?user_id=${user.user_id}&month=${month}`)
      .then((data) => {
        if (!cancelled && data.found) {
          setPrevious({ predictionId: data.prediction_id, createdAt: data.created_at });
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setCheckingExisting(false);
      });

    return () => {
      cancelled = true;
    };
  }, [user.user_id, month]);

  // ==========================================================
  // Run Prediction Against Flask Backend
  // ==========================================================

  const runPrediction = async (path, body) => {
    setLoading(true);
    setError("");

    try {
      const data = await apiRequest(path, {
        method: "POST",
        body: JSON.stringify({
          ...body,
          user_id: user.user_id
        })
      });

      setResult(data);

      return data;
    }

    catch (err) {
      setError(err.message);

      return null;
    }

    finally {
      setLoading(false);
    }
  };

  // ==========================================================
  // Analyse My Spending
  // ==========================================================
  // Pulls the month's real Income/Expense transactions plus the user's saved savings goal - the
  // backend aggregates them into the same input the model expects.

  const handleAnalyse = async () => {
    await runPrediction("/analyse", { month });
  };

  const value = {
    month,
    handleMonthChange,
    result,
    previous,
    loading,
    checkingExisting,
    error,
    handleAnalyse
  };

  return (
    <AIAnalysisContext.Provider value={value}>
      {children}
    </AIAnalysisContext.Provider>
  );
}
