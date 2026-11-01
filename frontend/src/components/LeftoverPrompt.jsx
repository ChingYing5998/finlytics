import { useState } from "react";
import { Link } from "react-router-dom";

import { apiRequest } from "../api";
import { formatMonthLabel } from "../pages/aiAnalysisShared";
import CurrencyField from "./CurrencyField";
import { keptKey, laterKey, leftoverReminderActive, todayStr, writeStorage } from "./leftoverReminder";


const formatCurrency = (amount) =>
  `RM${Number(amount).toLocaleString(undefined, { maximumFractionDigits: 0 })}`;

// Last day of a "YYYY-MM" month, e.g. "2026-10" -> "2026-10-31"
const lastDayOf = (month) => {
  const [year, monthNumber] = month.split("-").map(Number);
  const day = new Date(year, monthNumber, 0).getDate();
  return `${month}-${String(day).padStart(2, "0")}`;
};

// Reminds the user about money left over from earlier months (their
// available balance at the start of this month) and lets them move it
// into a savings goal, so it counts as saved. The money is recorded on
// the last day of last month, because it was earned before this month
// - this month's analysis and savings progress only use this month's
// income.
function LeftoverPrompt({ userId, currentMonth, previousMonth, leftover, goals }) {

  const activeGoals = goals.filter((goal) => goal.status === "Active");

  const [hidden, setHidden] = useState(
    () => !leftoverReminderActive(userId, currentMonth, leftover)
  );
  const [goalId, setGoalId] = useState(activeGoals[0]?.goal_id || "");
  const [amount, setAmount] = useState(String(Math.round(leftover)));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const keepAsBalance = () => {
    writeStorage(keptKey(userId, currentMonth), "1");
    setHidden(true);
  };

  const remindLater = () => {
    writeStorage(laterKey(userId), todayStr());
    setHidden(true);
  };

  if (hidden) return null;

  if (message) {
    return (
      <div className="leftover-card leftover-card-done">
        <span className="leftover-icon material-symbols-outlined" aria-hidden="true">check_circle</span>
        <div className="leftover-body">
          <p className="leftover-title">{message}</p>
          <p className="leftover-text">It is counted as saved up to {formatMonthLabel(previousMonth)}.</p>
        </div>
        <button type="button" className="secondary-button leftover-keep" onClick={() => setHidden(true)}>
          Close
        </button>
      </div>
    );
  }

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

      // The rest (if any) is kept as balance for this month
      writeStorage(keptKey(userId, currentMonth), "1");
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
          You have {formatCurrency(leftover)} left over from previous months
        </p>

        <p className="leftover-text">
          This is your available balance up to {formatMonthLabel(previousMonth)} that is not in a
          savings goal. Move it into a goal so it counts as saved, or keep it as your balance. It
          does not change this month&apos;s analysis.
        </p>

        <div className="leftover-form">

          {activeGoals.length > 0 ? (
            <>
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
            </>
          ) : (
            <Link to="/savings-goals" className="predict-button predict-button--compact">
              Create a Savings Goal
            </Link>
          )}

          <button type="button" className="secondary-button leftover-keep" onClick={remindLater}>
            Remind Me Later
          </button>

          <button type="button" className="secondary-button leftover-keep" onClick={keepAsBalance}>
            Keep as Balance
          </button>

        </div>

        {error && <p className="form-error">{error}</p>}

      </div>

    </div>

  );

}

export default LeftoverPrompt;
