import { useState } from "react";

import { apiRequest } from "../api";
import CurrencyField from "./CurrencyField";


// Date/toISOString converts to UTC, which silently shifts the
// calendar date by a day in any timezone ahead or behind UTC.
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

  // period_remaining is what's left of THIS period's planned
  // contribution (accounts for smaller top-ups already made this
  // period, e.g. RM300 today + RM150 another day). Falls back to
  // the full planned amount if nothing's been contributed yet this
  // period, or 0 if the period's goal has already been met.
  const defaultAmount = goal.period_remaining > 0
    ? goal.period_remaining
    : (goal.period_saved > 0 ? 0 : goal.contribution_amount);

  const [amount, setAmount] = useState(
    defaultAmount ? String(Math.round(defaultAmount * 100) / 100) : ""
  );
  const [date, setDate] = useState(today());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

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
          This contribution increases your savings goal and is not
          recorded as an expense.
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

            <input
              id="contributionDate"
              type="date"
              value={date}
              onChange={(event) => setDate(event.target.value)}
              required
            />

          </div>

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
