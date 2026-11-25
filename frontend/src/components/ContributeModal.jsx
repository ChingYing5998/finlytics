import { useEffect, useState } from "react";

import { apiRequest } from "../api";
import CurrencyField from "./CurrencyField";
import { showToast } from "./toastEvents";
import { formatMonthLabel } from "../pages/aiAnalysisShared";
import CalendarField from "./CalendarField";

// Date/toISOString converts to UTC, which silently shifts the calendar date by a day in any
// timezone ahead or behind UTC.
const today = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
};

const FREQUENCY_UNIT = { Daily: "day", Weekly: "week", Monthly: "month" };

const formatCurrency = (amount) =>
  `RM${Number(amount).toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  })}`;

function ContributeModal({ userId, goal, onClose, onSaved }) {
  // period_remaining is what's left of THIS period's planned contribution (accounts for smaller
  // top-ups already made this period, e.g. RM300 today + RM150 another day).
  const defaultAmount = goal.period_remaining > 0
    ? goal.period_remaining
    : (goal.period_saved > 0 ? 0 : goal.contribution_amount);

  const [amount, setAmount] = useState(
    defaultAmount ? String(Math.round(defaultAmount * 100) / 100) : ""
  );
  const [date, setDate] = useState(today());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  // Add Money is paid from the Available Balance of the month it is dated in, so show that balance.
  const month = date.slice(0, 7);
  const [balance, setBalance] = useState({ month: null, amount: null });

  useEffect(() => {
    let active = true;
    apiRequest(`/dashboard?user_id=${userId}&month=${month}`)
      .then((data) => { if (active) setBalance({ month, amount: data.closing_balance }); })
      .catch(() => { if (active) setBalance({ month, amount: null }); });
    return () => { active = false; };
  }, [userId, month]);

  const available = balance.month === month ? balance.amount : null;
  const overBalance = available !== null && Number(amount) > 0 && Number(amount) > available;

  const handleSubmit = async (event) => {
    event.preventDefault();

    if (amount === "" || Number(amount) <= 0) {
      setError("Please enter a valid amount.");
      return;
    }

    setSaving(true);
    setError("");

    try {
      await apiRequest(`/savings-goals/${goal.goal_id}/contribute`, {
        method: "POST",
        body: JSON.stringify({
          user_id: userId,
          amount: Number(amount),
          date
        })
      });

      showToast({
        tone: "success",
        text: available !== null
          ? `${formatCurrency(Number(amount))} added to ${goal.name}. Your ${formatMonthLabel(month)} Available Balance is now ${formatCurrency(available - Number(amount))}.`
          : `${formatCurrency(Number(amount))} added to ${goal.name}.`
      });
      onSaved();
    }

    catch (err) {
      setError(err.message);
    }

    finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-card" onClick={(event) => event.stopPropagation()}>
        <h3>Add Money to {goal.name}</h3>
        <p className="section-description">
          This money comes out of your <strong>Available Balance</strong> for{" "}
          {formatMonthLabel(month)}
          {available !== null && <> (<strong>{formatCurrency(available)}</strong> available)</>}.
          It is moved into this goal and is not recorded as an expense.
        </p>
        {goal.contribution_amount > 0 && (
          <p className="section-description">
            Your planned contribution is{" "}
            <strong>
              {formatCurrency(goal.contribution_amount)}/
              {FREQUENCY_UNIT[goal.contribution_frequency] || "month"}
            </strong>.{" "}

            {goal.period_saved > 0 ? (
              goal.period_remaining > 0 ? (
                <>
                  You've already added{" "}
                  {formatCurrency(goal.period_saved)} this{" "}
                  {FREQUENCY_UNIT[goal.contribution_frequency] || "month"} -{" "}
                  <strong>{formatCurrency(goal.period_remaining)}</strong> left.
                </>
              ) : (
                <>
                  You've already reached this{" "}
                  {FREQUENCY_UNIT[goal.contribution_frequency] || "month"}'s
                  planned contribution. Anything more goes ahead of
                  schedule.
                </>
              )
            ) : null}
          </p>
        )}

        <form onSubmit={handleSubmit}>
          <CurrencyField
            id="contributionAmount"
            label="Amount"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            required
          />
          <div className="form-group">
            <label htmlFor="contributionDate">Date</label>
            <CalendarField
              id="contributionDate"
              type="date"
              value={date}
              onChange={(event) => setDate(event.target.value)}
              required
            />
          </div>
          {overBalance && (
            <p className="form-message-with-icon form-warning">
              <span className="material-symbols-outlined message-icon" aria-hidden="true">warning</span>
              <span>This is more than your Available Balance, so your balance for {formatMonthLabel(month)} will
              go negative by {formatCurrency(Number(amount) - available)}.</span>
            </p>
          )}
          {error && <p className="form-error">{error}</p>}

          <div className="modal-actions">
            <button
              type="button"
              className="predict-button secondary-button"
              onClick={onClose}
              disabled={saving}
            >
              Cancel
            </button>
            <button type="submit" className="predict-button" disabled={saving}>
              {saving ? "Adding..." : "Add Money"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default ContributeModal;
