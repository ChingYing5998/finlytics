import { useEffect, useState } from "react";

import { apiRequest } from "../api";
import { formatMonthLabel } from "../pages/aiAnalysisShared";
import { GoalIcon } from "./CategoryIcon";
import LoadingSpinner from "./LoadingSpinner";

const FREQUENCY_UNIT = { Daily: "day", Weekly: "week", Monthly: "month" };

const displayName = (name) => name.replace(/_/g, " ");

const formatTypeLabel = (type) => type.replace(/_/g, " ");

const formatCurrency = (amount) =>
  `RM${Number(amount).toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  })}`;

const formatDate = (isoDate) =>
  new Date(`${isoDate}T00:00:00`).toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric"
  });

function GoalDetailsModal({ userId, goal, onClose, onAddMoney }) {
  const [contributions, setContributions] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    apiRequest(`/savings-goals/${goal.goal_id}/contributions?user_id=${userId}`)
      .then((data) => setContributions(data.contributions))
      .catch((err) => setError(err.message));
  }, [goal.goal_id, userId]);

  // total_contributed only ever grows (it ignores withdrawals), so progress/"goal reached" is
  // based on it rather than saved_amount.
  const totalContributed = goal.total_contributed ?? goal.saved_amount;
  const totalUsed = goal.total_used ?? 0;
  const hasUsage = totalUsed > 0;
  const remaining = Math.max(goal.target_amount - totalContributed, 0);

  const progress = goal.target_amount > 0
    ? Math.min(totalContributed / goal.target_amount, 1)
    : 0;

  // The date the running total of contributions first reached the target - distinct from Target
  // Date (when the user meant to reach it by).
  const reachedDate = (() => {
    if (!contributions || goal.target_amount <= 0 || totalContributed < goal.target_amount) {
      return null;
    }

    const chronological = [...contributions].sort(
      (a, b) => a.contribution_date.localeCompare(b.contribution_date)
    );

    let running = 0;

    for (const contribution of chronological) {
      running += contribution.amount;

      if (running >= goal.target_amount) {
        return contribution.contribution_date;
      }
    }

    return null;
  })();

  const reachedEarly = Boolean(
    reachedDate && goal.target_date && reachedDate.slice(0, 7) < goal.target_date
  );

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-card modal-card-wide" onClick={(event) => event.stopPropagation()}>
        <h3 className="goal-modal-title"><GoalIcon emoji={goal.icon} size={32} />{goal.name}</h3>
        <div className="goal-details-summary">
          <div className="goal-details-summary-row">
            <span>Target</span>
            <span>{formatCurrency(goal.target_amount)}</span>
          </div>
          <div className="goal-details-summary-row">
            <span>Goal Reached</span>
            <span>{(progress * 100).toFixed(1)}%</span>
          </div>
          <div className="goal-details-summary-row">
            <span>{hasUsage ? <><span className="material-symbols-outlined inline-icon" aria-hidden="true">savings</span> Originally Saved</> : "Saved"}</span>
            <span>{formatCurrency(totalContributed)}</span>
          </div>
          {hasUsage && (
            <div className="goal-details-summary-row">
              <span>Used</span>
              <span>{formatCurrency(totalUsed)}</span>
            </div>
          )}

          {hasUsage && (
            <div className="goal-details-summary-row">
              <span>Available</span>
              <span>{formatCurrency(goal.saved_amount)}</span>
            </div>
          )}

          <div className="goal-details-summary-row">
            <span>Remaining To Save</span>
            <span>{formatCurrency(remaining)}</span>
          </div>
          {reachedDate && (
            <div className="goal-details-summary-row">
              <span>{reachedEarly ? "Completed Early" : "Completed"}</span>
              <span>{formatDate(reachedDate)}</span>
            </div>
          )}

          {goal.target_date && (
            <div className="goal-details-summary-row">
              <span>Target Date</span>
              <span>{formatMonthLabel(goal.target_date)}</span>
            </div>
          )}

          {goal.contribution_amount > 0 && (
            <div className="goal-details-summary-row">
              <span>Required</span>
              <span>
                {formatCurrency(goal.contribution_amount)}/
                {FREQUENCY_UNIT[goal.contribution_frequency] || "month"}
              </span>
            </div>
          )}

          {goal.linked_category && (
            <div className="goal-details-summary-row">
              <span>Linked Category</span>
              <span>{displayName(goal.linked_category)}</span>
            </div>
          )}

          {goal.status && goal.status !== "Active" && (
            <div className="goal-details-summary-row">
              <span>Status</span>
              <span>{goal.status}</span>
            </div>
          )}
        </div>
        {goal.status !== "Completed" && goal.status !== "Closed" && (
          <p className="form-hint form-hint-with-icon goal-details-edit-hint">
            <span className="material-symbols-outlined" aria-hidden="true">info</span>
            <span>You can change the target, date and monthly amount with Edit on the goal card.</span>
          </p>
        )}
        <p className="flag-card-label goal-details-history-label">
          Goal Activity
        </p>
        {error && <p className="form-error">{error}</p>}

        {!contributions ? (
          <LoadingSpinner text="Loading goal activity..." />
        ) : contributions.length === 0 ? (
          <p className="section-description">
            No activity yet. Add money to start tracking your savings
            progress.
          </p>
        ) : (
          <>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Amount</th>
                  <th>Type</th>
                </tr>
              </thead>
              <tbody>
                {contributions.map((contribution) => {
                  const isWithdrawal = contribution.amount < 0;

                  return (
                    <tr key={contribution.contribution_id}>
                      <td>{formatDate(contribution.contribution_date)}</td>
                      <td className={isWithdrawal ? "value-negative" : "value-positive"}>
                        {isWithdrawal ? "-" : "+"}
                        {formatCurrency(Math.abs(contribution.amount))}
                      </td>
                      <td>{formatTypeLabel(contribution.type)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <p className="goal-details-total">
              {hasUsage ? "Available" : "Total Saved"} <strong>{formatCurrency(goal.saved_amount)}</strong>
            </p>
          </>
        )}

        {goal.status === "Paused" && (
          <p className="savings-goal-paused-note">
            <span className="material-symbols-outlined" aria-hidden="true">pause_circle</span>
            This goal is paused, so no money can be added. Resume it from the goal card to continue.
          </p>
        )}

        {goal.status === "Completed" && (
          <p className="form-hint form-hint-with-icon">
            <span className="material-symbols-outlined" aria-hidden="true">check_circle</span>
            <span>This goal is completed, so it can no longer be edited or receive more money. The money saved in it can still be used to pay for an expense.</span>
          </p>
        )}

        {(goal.status === "Active" || !goal.status) && (
          <div className="goal-details-lifecycle-actions">
            <button
              type="button"
              className="predict-button goal-details-add-money"
              onClick={onAddMoney}
            >
              + Add Money
            </button>
          </div>
        )}

        <div className="modal-actions">
          <button
            type="button"
            className="predict-button secondary-button"
            onClick={onClose}
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

export default GoalDetailsModal;
