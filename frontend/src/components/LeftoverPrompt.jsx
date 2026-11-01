import { useState } from "react";
import { Link } from "react-router-dom";

import { apiRequest } from "../api";
import { formatMonthLabel } from "../pages/aiAnalysisShared";
import CurrencyField from "./CurrencyField";


const formatCurrency = (amount) =>
  `RM${Number(amount).toLocaleString(undefined, { maximumFractionDigits: 0 })}`;

// Last day of a "YYYY-MM" month, e.g. "2026-10" -> "2026-10-31"
const lastDayOf = (month) => {
  const [year, monthNumber] = month.split("-").map(Number);
  const day = new Date(year, monthNumber, 0).getDate();
  return `${month}-${String(day).padStart(2, "0")}`;
};

const dismissKey = (userId, month) => `fyp_leftover_dismissed_${userId}_${month}`;

const isDismissed = (userId, month) => {
  try {
    return localStorage.getItem(dismissKey(userId, month)) === "1";
  }
  catch {
    return false;
  }
};


// Shown at the start of a month when money was left over last month
// (income - spending - goal savings). The user can move it into a
// savings goal, so it counts as saved, or keep it as their balance.
// The money is recorded as saved on the last day of last month,
// because it is last month's money - this month's analysis and
// savings progress only look at this month's income.
function LeftoverPrompt({ userId, previousMonth, leftover, goals }) {

  const activeGoals = goals.filter((goal) => goal.status === "Active");

  const [hidden, setHidden] = useState(() => isDismissed(userId, previousMonth));
  const [goalId, setGoalId] = useState(activeGoals[0]?.goal_id || "");
  const [amount, setAmount] = useState(String(Math.round(leftover)));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const remember = () => {
    try {
      localStorage.setItem(dismissKey(userId, previousMonth), "1");
    }
    catch {
      // Storage unavailable - the prompt just shows again next time
    }
  };

  const dismiss = () => {
    remember();
    setHidden(true);
  };

  if (hidden) return null;

  if (message) {
    return (
      <div className="leftover-card leftover-card-done">
        <span className="leftover-icon material-symbols-outlined" aria-hidden="true">check_circle</span>
        <div className="leftover-body">
          <p className="leftover-title">{message}</p>
          <p className="leftover-text">It is counted as saved in {formatMonthLabel(previousMonth)}.</p>
        </div>
        <button type="button" className="secondary-button leftover-keep" onClick={() => setHidden(true)}>
          Close
        </button>
      </div>
    );
  }

  if (leftover < 1) return null;

  const handleMove = async () => {

    const value = Number(amount);

    if (!goalId || !(value > 0)) {
      setError("Choose a goal and enter an amount above RM0.");
      return;
    }

    if (value > leftover) {
      setError(`You can move up to ${formatCurrency(leftover)}.`);
      return;
    }

    setSaving(true);
    setError("");

    try {

      await apiRequest(`/savings-goals/${goalId}/contribute`, {
        method: "POST",
        body: JSON.stringify({
          user_id: userId,
          amount: value,
          date: lastDayOf(previousMonth)
        })
      });

      const goal = activeGoals.find((item) => item.goal_id === Number(goalId));
      remember();
      setMessage(`${formatCurrency(value)} moved to ${goal?.name || "your goal"}.`);

    }
    catch (err) {
      setError(err.message);
    }
    finally {
      setSaving(false);
    }

  };

  return (

    <div className="leftover-card">

      <span className="leftover-icon material-symbols-outlined" aria-hidden="true">savings</span>

      <div className="leftover-body">

        <p className="leftover-title">
          You had {formatCurrency(leftover)} left from {formatMonthLabel(previousMonth)}
        </p>

        <p className="leftover-text">
          Move it into a savings goal so it counts as saved, or keep it as your balance.
          It is last month&apos;s money, so it does not change this month&apos;s analysis.
        </p>

        {activeGoals.length > 0 ? (

          <div className="leftover-form">

            <select
              value={goalId}
              onChange={(event) => setGoalId(event.target.value)}
              aria-label="Savings goal"
            >
              {activeGoals.map((goal) => (
                <option key={goal.goal_id} value={goal.goal_id}>
                  {goal.icon} {goal.name}
                </option>
              ))}
            </select>

            <CurrencyField
              id="leftoverAmount"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
            />

            <button
              type="button"
              className="predict-button predict-button--compact"
              onClick={handleMove}
              disabled={saving}
            >
              {saving ? "Moving..." : "Move to Goal"}
            </button>

            <button type="button" className="secondary-button leftover-keep" onClick={dismiss}>
              Keep It
            </button>

          </div>

        ) : (

          <div className="leftover-form">
            <Link to="/savings-goals" className="predict-button predict-button--compact">
              Create a Savings Goal
            </Link>
            <button type="button" className="secondary-button leftover-keep" onClick={dismiss}>
              Keep It
            </button>
          </div>

        )}

        {error && <p className="form-error">{error}</p>}

      </div>

    </div>

  );

}

export default LeftoverPrompt;
