import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";

import { apiRequest } from "../api";
import { formatMonthLabel } from "../pages/aiAnalysisShared";
import CurrencyField from "./CurrencyField";
import { goalSymbol } from "./categorySymbols";
import { keptKey, laterKey, leftoverReminderActive, todayStr, writeStorage } from "./leftoverReminder";


// Exact amount with cents, e.g. RM5,999.51
const formatCurrency = (amount) =>
  `RM${Number(amount).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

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
function LeftoverPrompt({ userId, currentMonth, previousMonth, leftover, goals, onHide, onMoved }) {

  const activeGoals = goals.filter((goal) => goal.status === "Active");
  const navigate = useNavigate();

  const [hidden, setHidden] = useState(
    () => !leftoverReminderActive(userId, currentMonth, leftover)
  );
  const [goalId, setGoalId] = useState(activeGoals[0]?.goal_id || "");
  const [amount, setAmount] = useState(Number(leftover).toFixed(2));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const hide = () => {
    setHidden(true);
    onHide?.();
  };

  const keepAsBalance = () => {
    writeStorage(keptKey(userId, currentMonth), "1");
    hide();
  };

  const remindLater = () => {
    writeStorage(laterKey(userId), todayStr());
    hide();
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
        <button type="button" className="secondary-button leftover-keep" onClick={hide}>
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

    // Small tolerance for rounding to cents
    if (value > leftover + 0.005) {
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
      onMoved?.();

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

      <div className="leftover-header">

        <span className="leftover-header-icon">
          <span className="material-symbols-outlined" aria-hidden="true">savings</span>
        </span>

        <div className="leftover-header-text">
          <p className="leftover-title">Money left over from previous months</p>
          <p className="leftover-text">
            Your available balance up to {formatMonthLabel(previousMonth)} is not in a savings
            goal yet. Move it into a goal so it counts as saved. This does not change this
            month&apos;s analysis.
          </p>
        </div>

        <p className="leftover-amount">{formatCurrency(leftover)}</p>

      </div>

      {activeGoals.length > 0 ? (

        <>

          <p className="leftover-step">Choose a goal</p>

          <div className="leftover-goal-grid" role="radiogroup" aria-label="Savings goal">

            {activeGoals.map((goal) => {

              const selected = Number(goalId) === goal.goal_id;

              return (
                <button
                  type="button"
                  key={goal.goal_id}
                  role="radio"
                  aria-checked={selected}
                  className={`leftover-goal ${selected ? "leftover-goal-selected" : ""}`}
                  onClick={() => setGoalId(goal.goal_id)}
                >
                  <span className="savings-goal-icon-badge">
                    <span className="material-symbols-outlined" aria-hidden="true">{goalSymbol(goal.icon)}</span>
                  </span>
                  <span className="leftover-goal-text">
                    <span className="leftover-goal-name">{goal.name}</span>
                    <span className="leftover-goal-sub">
                      {formatCurrency(goal.saved_amount || 0)} saved
                    </span>
                  </span>
                  {selected && (
                    <span className="material-symbols-outlined leftover-goal-check" aria-hidden="true">check_circle</span>
                  )}
                </button>
              );

            })}

            <button
              type="button"
              className="leftover-goal leftover-goal-new"
              onClick={() => navigate("/savings-goals?new=1")}
            >
              <span className="material-symbols-outlined" aria-hidden="true">add</span>
              <span className="leftover-goal-name">New goal</span>
            </button>

          </div>

          <div className="leftover-move-row">

            <CurrencyField
              id="leftoverAmount"
              label="Amount to move"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
            />

            <button
              type="button"
              className="predict-button leftover-move-button"
              onClick={handleMove}
              disabled={saving}
            >
              {saving ? "Moving..." : "Move to Goal"}
            </button>

          </div>

        </>

      ) : (

        <div className="leftover-move-row">
          <Link to="/savings-goals?new=1" className="predict-button leftover-move-button">
            Create a Savings Goal
          </Link>
        </div>

      )}

      {error && <p className="form-error">{error}</p>}

      <div className="leftover-footer">
        <button type="button" className="leftover-link" onClick={remindLater} title="Hide this until tomorrow">
          Remind me tomorrow
        </button>
        <button
          type="button"
          className="leftover-link"
          onClick={keepAsBalance}
          title="Leave the money as your balance and hide this until next month"
        >
          Keep it as balance
        </button>
      </div>

    </div>

  );

}

export default LeftoverPrompt;
