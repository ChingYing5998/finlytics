import { useState } from "react";

import { apiRequest } from "../api";
import { formatMonthLabel } from "../pages/aiAnalysisShared";
import CurrencyField from "./CurrencyField";
import { goalSymbol } from "./categorySymbols";
import CalendarField from "./CalendarField";

const ICON_CHOICES = [
  "🎯", "✈️", "🏠", "🚗", "🎓", "💍", "👶", "🏥",
  "💻", "📱", "🎉", "🛡️", "🐾", "🏖️", "🎁", "📦"
];

const GOAL_NAME_SUGGESTIONS = [
  { name: "Emergency Fund", icon: "🛡️" },
  { name: "Travel", icon: "✈️" },
  { name: "House", icon: "🏠" },
  { name: "Car", icon: "🚗" },
  { name: "Education", icon: "🎓" },
  { name: "Wedding", icon: "💍" }
];

// Average weeks/days per month - mirrors backend/savings_goals.py's FREQUENCY_MULTIPLIERS, used
// here only to derive the required contribution for the selected cadence.
const FREQUENCY_MULTIPLIERS = { Daily: 30.44, Weekly: 4.345, Monthly: 1 };
const FREQUENCY_UNIT = { Daily: "day", Weekly: "week", Monthly: "month" };

const formatCurrency = (amount) =>
  `RM${Number(amount).toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  })}`;

// Date/toISOString converts to UTC, which silently shifts the calendar date/month by one in any
// timezone ahead or behind UTC.
const today = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
};
const currentMonth = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
};

// Whole months from today through the target month, inclusive of the target month itself (so "this
// month" as a target still gives at least 1, never 0 or negative).
const monthsUntil = (targetDateStr) => {
  if (!targetDateStr) return null;

  const [targetYear, targetMonth] = targetDateStr.split("-").map(Number);
  const now = new Date();

  const months =
    (targetYear - now.getFullYear()) * 12 +
    (targetMonth - (now.getMonth() + 1)) +
    1;

  return Math.max(months, 1);
};

function CreateSavingsGoalModal({ userId, initialGoal, initialName, monthlyTarget = 0, unassignedTarget = 0, startFlexible = false, onClose, onSaved }) {
  // initialName comes from a goal type picked during onboarding (e.g. "Emergency Fund"), so the
  // new goal starts with that name and icon.
  const suggestedIcon = GOAL_NAME_SUGGESTIONS.find(
    (suggestion) => suggestion.name.toLowerCase() === (initialName || "").toLowerCase()
  )?.icon;
  const [name, setName] = useState(initialGoal?.name || initialName || "");
  const [icon, setIcon] = useState(initialGoal?.icon || suggestedIcon || ICON_CHOICES[0]);
  const [targetAmount, setTargetAmount] = useState(
    initialGoal ? Number(initialGoal.target_amount).toFixed(2) : ""
  );
  const [targetDate, setTargetDate] = useState(initialGoal?.target_date || "");
  const [frequency, setFrequency] = useState(initialGoal?.contribution_frequency || "Monthly");
  // No UI to set this anymore (see payload below).
  const linkedCategory = initialGoal?.linked_category || "";
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  // Savings from before the goal existed in the app (e.g. cash already set aside) - only offered
  // when creating a new goal.
  const [hasExistingSavings, setHasExistingSavings] = useState(false);
  const [existingSavingsAmount, setExistingSavingsAmount] = useState("");
  const [existingSavingsDate, setExistingSavingsDate] = useState(today());

  // Recalculating live is right for a brand-new goal, but for an existing one it would silently
  // show a different number than what was actually saved.
  const [planTouched, setPlanTouched] = useState(false);

  // "Flexible": the user only adds money when they have some left over (e.g. from an earlier
  // month), with no fixed regular amount.
  const [flexible, setFlexible] = useState(
    initialGoal
      ? Number(initialGoal.contribution_amount || 0) === 0
        && Number(initialGoal.saved_amount || 0) < Number(initialGoal.target_amount || 0)
      : startFlexible
  );

  const isEditing = Boolean(initialGoal);

  const alreadySaved = isEditing
    ? (initialGoal?.saved_amount || 0)
    : (hasExistingSavings ? Number(existingSavingsAmount || 0) : 0);

  // Only relevant while creating: if what's already saved already covers the target, there's
  // nothing left to plan for, so Target Date/Contribution Frequency (and the required-contribution
  // sentence, which needs a target date to compute) are pointless to ask for.
  const isFullyReached = !isEditing
    && hasExistingSavings
    && targetAmount !== ""
    && alreadySaved >= Number(targetAmount);

  const months = monthsUntil(targetDate);

  const suggestedMonthly = (months && targetAmount)
    ? Math.max((Number(targetAmount) - alreadySaved) / months, 0)
    : null;

  const liveSuggestion = suggestedMonthly !== null
    ? suggestedMonthly / FREQUENCY_MULTIPLIERS[frequency]
    : null;

  // The required contribution for the goal - not user-editable.
  const requiredContribution = (isEditing && !planTouched)
    ? initialGoal.contribution_amount
    : liveSuggestion;

  const handleSubmit = async (event) => {
    event.preventDefault();
    const trimmedName = name.trim();

    if (!trimmedName) {
      setError("Goal name is required.");
      return;
    }

    if (targetAmount === "" || Number(targetAmount) <= 0) {
      setError("Please enter a valid target amount.");
      return;
    }

    if (hasExistingSavings && (existingSavingsAmount === "" || Number(existingSavingsAmount) < 0)) {
      setError("Please enter a valid amount already saved.");
      return;
    }

    if (!isFullyReached) {
      if (!targetDate) {
        setError("Please choose a target date.");
        return;
      }

      if (!flexible && requiredContribution === null) {
        setError("Please choose a target date to calculate the required contribution.");
        return;
      }
    }

    setSaving(true);
    setError("");

    const payload = {
      user_id: userId,
      name: trimmedName,
      icon,
      target_amount: Number(targetAmount),
      target_date: targetDate || currentMonth(),
      contribution_amount: isFullyReached || flexible ? 0 : requiredContribution,
      contribution_frequency: flexible ? "Monthly" : frequency,
      linked_category: linkedCategory || null
    };

    try {
      if (isEditing) {
        await apiRequest(`/savings-goals/${initialGoal.goal_id}`, {
          method: "PUT",
          body: JSON.stringify(payload)
        });
      }

      else {
        const created = await apiRequest("/savings-goals", {
          method: "POST",
          body: JSON.stringify(payload)
        });

        if (hasExistingSavings && Number(existingSavingsAmount) > 0) {
          await apiRequest(`/savings-goals/${created.goal_id}/contribute`, {
            method: "POST",
            body: JSON.stringify({
              user_id: userId,
              amount: Number(existingSavingsAmount),
              date: existingSavingsDate,
              type: "Initial"
            })
          });
        }
      }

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
        <h3>{isEditing ? "Edit Savings Goal" : "New Savings Goal"}</h3>

        {/* How much of the monthly savings target is still free for a new goal, so goals don't
           add up to more than the target. */}
        {!isEditing && monthlyTarget > 0 && (
          <p className={`goal-target-hint ${unassignedTarget > 0 ? "" : "goal-target-hint-full"}`}>
            {unassignedTarget > 0
              ? <>{formatCurrency(unassignedTarget)} of your {formatCurrency(monthlyTarget)} monthly savings target is not assigned to a goal yet.</>
              : <>Your {formatCurrency(monthlyTarget)} monthly savings target is already fully assigned to your goals. To add this goal, raise your target or lower another goal&apos;s amount.</>}
          </p>
        )}

        <form onSubmit={handleSubmit}>
          <div className="form-group">
            <label htmlFor="goalName">Goal Name</label>
            <input
              id="goalName"
              type="text"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="e.g. Japan Trip"
              autoFocus
            />
          </div>
          <div className="form-group">
            <label>What you're saving towards:</label>
            <div className="goal-name-suggestions">
              {GOAL_NAME_SUGGESTIONS.map((suggestion) => (
                <button
                  key={suggestion.name}
                  type="button"
                  className={`goal-name-suggestion-chip ${
                    name === suggestion.name ? "goal-name-suggestion-chip-selected" : ""
                  }`}
                  onClick={() => {
                    setName(suggestion.name);
                    setIcon(suggestion.icon);
                  }}
                >
                  {suggestion.name}
                </button>
              ))}
            </div>
          </div>
          <div className="form-group">
            <label>Icon</label>
            <div className="icon-picker-grid">
              {ICON_CHOICES.map((choice) => (
                <button
                  key={choice}
                  type="button"
                  className={`icon-picker-option ${icon === choice ? "icon-picker-option-selected" : ""}`}
                  onClick={() => setIcon(choice)}
                  aria-label={`Choose icon ${goalSymbol(choice).replace(/_/g, " ")}`}
                >
                  <span className="material-symbols-outlined">{goalSymbol(choice)}</span>
                </button>
              ))}
            </div>
          </div>
          <CurrencyField
            id="targetAmount"
            label="Target Amount"
            value={targetAmount}
            onChange={(event) => {
              setPlanTouched(true);
              setTargetAmount(event.target.value);
            }}
            required
          />
          {isEditing && (
            <div className="form-group">
              <label>Already Saved</label>
              <p className="modal-readonly-value">{formatCurrency(alreadySaved)}</p>
            </div>
          )}

          {!isEditing && (
            <>
              <label className="paid-from-savings-toggle">
                <input
                  type="checkbox"
                  checked={hasExistingSavings}
                  onChange={(event) => setHasExistingSavings(event.target.checked)}
                />
                <span>I already have savings for this goal</span>
              </label>
              {hasExistingSavings && (
                <>
                  <CurrencyField
                    id="existingSavingsAmount"
                    label="Amount Already Saved"
                    value={existingSavingsAmount}
                    onChange={(event) => setExistingSavingsAmount(event.target.value)}
                    required
                  />
                  <p className="section-description">
                    Money you saved before using Finlytics. It counts towards this goal&apos;s
                    progress but is not taken from your Available Balance.
                  </p>
                  <div className="form-group">
                    <label htmlFor="existingSavingsDate">Date Already Saved</label>
                    <CalendarField
                      id="existingSavingsDate"
                      type="date"
                      value={existingSavingsDate}
                      onChange={(event) => setExistingSavingsDate(event.target.value)}
                      required
                    />
                  </div>
                </>
              )}
            </>
          )}

          {isFullyReached ? (
            <p className="section-description goal-already-reached">
              <span className="material-symbols-outlined inline-icon inline-icon-inherit" aria-hidden="true">check_circle</span> Goal already reached
            </p>
          ) : (
            <>
              <div className="form-group">
                <label htmlFor="targetDate">Target Date</label>
                <CalendarField
                  id="targetDate"
                  type="month"
                  value={targetDate}
                  onChange={(event) => {
                    setPlanTouched(true);
                    setTargetDate(event.target.value);
                  }}
                  required
                />
              </div>
              <div className="form-group">
                <label>How will you save?</label>
                <div className="spending-type-toggle goal-plan-toggle">
                  <label className="spending-type-option">
                    <input
                      type="radio"
                      name="goalPlan"
                      checked={!flexible}
                      onChange={() => { setPlanTouched(true); setFlexible(false); }}
                    />
                    <span>A fixed amount regularly</span>
                  </label>
                  <label className="spending-type-option">
                    <input
                      type="radio"
                      name="goalPlan"
                      checked={flexible}
                      onChange={() => { setPlanTouched(true); setFlexible(true); }}
                    />
                    <span>Only when I have extra money</span>
                  </label>
                </div>
                {flexible && (
                  <p className="form-hint">
                    No fixed amount: add money with Add Money whenever you have some left over.
                    This goal gets no monthly reminders and isn&apos;t part of your monthly savings target.
                  </p>
                )}
              </div>
              {!flexible && (
              <div className="form-group">
                <label htmlFor="contributionFrequency">Contribution Frequency</label>
                <select
                  id="contributionFrequency"
                  value={frequency}
                  onChange={(event) => {
                    setPlanTouched(true);
                    setFrequency(event.target.value);
                  }}
                >
                  <option value="Monthly">Monthly</option>
                  <option value="Weekly">Weekly</option>
                  <option value="Daily">Daily</option>
                </select>
              </div>
              )}

              {!flexible && requiredContribution !== null && targetAmount && (
                <p className="section-description">
                  You need approximately{" "}
                  <strong>
                    {formatCurrency(requiredContribution)}/{FREQUENCY_UNIT[frequency]}
                  </strong>{" "}
                  to reach {formatCurrency(targetAmount)} by{" "}
                  {formatMonthLabel(targetDate)}.
                </p>
              )}
            </>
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
              {saving ? "Saving..." : isEditing ? "Save Changes" : "Create Goal"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default CreateSavingsGoalModal;
