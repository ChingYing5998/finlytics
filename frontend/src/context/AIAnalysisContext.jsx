import { useEffect, useState } from "react";

import { apiRequest } from "../api";
import { useAuth } from "./useAuth";
import { AIAnalysisContext } from "./aiAnalysisContextValue";


// Date/toISOString converts to UTC, which can land on the wrong
// side of a month boundary in any timezone ahead or behind UTC.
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
  // Load Whatever Was Already Analysed For This Month
  // ==========================================================
  // AI Spending Analysis is now one record per month (see
  // save_prediction()) - switching months here shows that month's
  // saved result immediately, the same way Financial History's
  // "View" link does, rather than requiring "Analyse My Spending" to
  // be clicked again just to see a result that already exists.

  const [checkingExisting, setCheckingExisting] = useState(true);

  useEffect(() => {

    let cancelled = false;

    // eslint-disable-next-line react-hooks/set-state-in-effect -- standard fetch-on-month-change loading pattern
    setCheckingExisting(true);
    setResult(null);
    setError("");

    apiRequest(`/assessment-for-month?user_id=${user.user_id}&month=${month}`)
      .then((data) => {
        if (!cancelled && data.found) setResult(data);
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
  // Pulls the month's real Income/Expense transactions plus the
  // user's saved savings goal - the backend aggregates them into
  // the same input the model expects.

  const handleAnalyse = async () => {

    await runPrediction("/analyse", { month });

  };


  const value = {
    month,
    handleMonthChange,
    result,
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
