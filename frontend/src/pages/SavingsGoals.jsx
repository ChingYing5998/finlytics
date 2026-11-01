import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { apiRequest } from "../api";
import { useAuth } from "../context/useAuth";
import { formatMonthLabel } from "./aiAnalysisShared";
import CurrencyField from "../components/CurrencyField";
import CreateSavingsGoalModal from "../components/CreateSavingsGoalModal";
import ContributeModal from "../components/ContributeModal";
import GoalDetailsModal from "../components/GoalDetailsModal";
import DeleteConfirmModal from "../components/DeleteConfirmModal";
import FinishGoalModal from "../components/FinishGoalModal";
import { goalSymbol } from "../components/categorySymbols";
import "../App.css";


const formatCurrency = (amount) =>
  `RM${Number(amount).toLocaleString(undefined, {
    maximumFractionDigits: 0
  })}`;

const FREQUENCY_PERIOD_PHRASE = { Daily: "today", Weekly: "this week", Monthly: "this month" };

const STATUS_BADGE = {
  Paused: { icon: "pause_circle", label: "Paused" },
  Completed: { icon: "check_circle", label: "Completed" },
  Closed: { icon: "block", label: "Closed" }
};


function SavingsGoals() {

  const { user } = useAuth();

  const [goals, setGoals] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // Monthly Savings Target: used as "Desired Savings" whenever an AI
  // Spending Analysis is run, instead of entering it manually each
  // time. Previously lived on the Settings page, which duplicated
  // this page's purpose - moved here so there's one place for
  // everything "savings goal".
  const [monthlyTarget, setMonthlyTarget] = useState("");
  const [monthlyTargetSaving, setMonthlyTargetSaving] = useState(false);
  const [monthlyTargetSaved, setMonthlyTargetSaved] = useState(false);
  const [monthlyTargetError, setMonthlyTargetError] = useState("");

  // The saved target (not the text box) and what was put into goals
  // this month, for the progress line under the target
  const [savedTarget, setSavedTarget] = useState(0);
  const [savedThisMonth, setSavedThisMonth] = useState(0);
  const [onboardingGoalTags, setOnboardingGoalTags] = useState([]);

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [createGoalName, setCreateGoalName] = useState("");
  const [editingGoal, setEditingGoal] = useState(null);
  const [contributingGoal, setContributingGoal] = useState(null);
  const [viewingGoal, setViewingGoal] = useState(null);
  const [deletingGoal, setDeletingGoal] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [finishingGoal, setFinishingGoal] = useState(null);
  const [openMenuGoalId, setOpenMenuGoalId] = useState(null);
  // Where the trigger button was when clicked - the menu is first
  // rendered off-screen against this so its real height can be
  // measured, then repositioned (see the layout effect below). A
  // height guessed in advance would be wrong whenever the menu has
  // fewer rows (a Completed/Closed goal only shows Delete), causing
  // it to flip upward even when there was plenty of room below.
  const [menuTriggerRect, setMenuTriggerRect] = useState(null);
  const [menuPosition, setMenuPosition] = useState(null);
  const menuRef = useRef(null);

  const closeMenu = () => {
    setOpenMenuGoalId(null);
    setMenuTriggerRect(null);
    setMenuPosition(null);
  };

  useEffect(() => {

    if (openMenuGoalId === null) return;

    const handleClickOutside = (event) => {
      if (menuRef.current && !menuRef.current.contains(event.target)) {
        closeMenu();
      }
    };

    document.addEventListener("mousedown", handleClickOutside);

    return () => document.removeEventListener("mousedown", handleClickOutside);

  }, [openMenuGoalId]);

  useLayoutEffect(() => {

    if (!menuTriggerRect || !menuRef.current) return;

    const menuHeight = menuRef.current.getBoundingClientRect().height;
    const spaceBelow = window.innerHeight - menuTriggerRect.bottom;
    const openUpward = spaceBelow < menuHeight + 12;

    setMenuPosition({
      top: openUpward
        ? menuTriggerRect.top - menuHeight - 6
        : menuTriggerRect.bottom + 6,
      left: Math.max(8, menuTriggerRect.right - 180)
    });

  }, [menuTriggerRect]);


  const loadGoals = () => {

    setLoading(true);
    setError("");

    apiRequest(`/savings-goals?user_id=${user.user_id}`)
      .then((data) => setGoals(data.goals))
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));

    // Refresh this month's saved amount too, as contributing to a goal
    // changes it
    apiRequest(`/preferences?user_id=${user.user_id}`)
      .then((data) => setSavedThisMonth(data.saved_this_month || 0))
      .catch(() => {});

  };

  // eslint-disable-next-line react-hooks/set-state-in-effect -- standard fetch-on-mount pattern
  useEffect(loadGoals, [user.user_id]);

  useEffect(() => {

    // eslint-disable-next-line react-hooks/set-state-in-effect -- standard fetch-on-mount pattern
    apiRequest(`/preferences?user_id=${user.user_id}`)
      .then((data) => {
        setMonthlyTarget(data.savings_goal > 0 ? String(data.savings_goal) : "");
        setSavedTarget(data.savings_goal || 0);
        setSavedThisMonth(data.saved_this_month || 0);
        setOnboardingGoalTags(data.goals);
      })
      .catch(() => {
        // Non-critical for this page - the rest of it still works
        // without the monthly target loading.
      });

  }, [user.user_id]);

  const handleSaveMonthlyTarget = async (event) => {

    event.preventDefault();

    setMonthlyTargetSaving(true);
    setMonthlyTargetError("");
    setMonthlyTargetSaved(false);

    try {

      await apiRequest("/savings-goal", {
        method: "PUT",
        body: JSON.stringify({
          user_id: user.user_id,
          monthly_savings_target: Number(monthlyTarget) || 0
        })
      });

      setMonthlyTargetSaved(true);
      setSavedTarget(Number(monthlyTarget) || 0);

    }

    catch (err) {

      setMonthlyTargetError(err.message);

    }

    finally {

      setMonthlyTargetSaving(false);

    }

  };


  const handleDelete = async () => {

    if (!deletingGoal) return;

    setError("");
    setDeleting(true);

    try {

      await apiRequest(`/savings-goals/${deletingGoal.goal_id}?user_id=${user.user_id}`, {
        method: "DELETE"
      });

      setDeletingGoal(null);
      loadGoals();

    }

    catch (err) {

      setError(err.message);

    }

    finally {

      setDeleting(false);

    }

  };


  const handlePauseToggle = async (goal) => {

    setError("");

    const endpoint = goal.status === "Paused" ? "resume" : "pause";

    try {

      await apiRequest(`/savings-goals/${goal.goal_id}/${endpoint}`, {
        method: "PUT",
        body: JSON.stringify({ user_id: user.user_id })
      });

      loadGoals();

    }

    catch (err) {

      setError(err.message);

    }

  };


  // Goals still being saved for (not paused or completed), and how
  // much of the monthly savings target they don't cover yet
  const activeGoals = goals.filter((goal) => goal.status === "Active");
  const unassignedTarget = savedTarget - activeGoals.reduce(
    (sum, goal) => sum + (goal.monthly_contribution || 0), 0
  );

  return (

    <div className="savings-goals-page">

      <section className="card">

        <h2>
          <span className="section-icon-badge section-icon-badge-accent"><span className="material-symbols-outlined" aria-hidden="true">savings</span></span>
          Monthly Savings Target
        </h2>

        <p className="section-description">
          How much you plan to save each month.
        </p>

        <form onSubmit={handleSaveMonthlyTarget}>

          <CurrencyField
            id="monthlyTarget"
            label="Monthly Savings Target"
            value={monthlyTarget}
            onChange={(event) => setMonthlyTarget(event.target.value)}
            placeholder="e.g. 1000"
          />

          {monthlyTargetError && <p className="form-error">{monthlyTargetError}</p>}

          {monthlyTargetSaved && !monthlyTargetError && (
            <p className="checkin-done-banner">✓ Monthly savings target saved.</p>
          )}

          <button type="submit" className="predict-button" disabled={monthlyTargetSaving}>
            {monthlyTargetSaving ? "Saving..." : "Save Target"}
          </button>

        </form>

        {savedTarget > 0 && activeGoals.length > 0 && (

          <div className="savings-target-split">

            <p className="savings-target-split-title">How your target is split</p>

            {activeGoals.map((goal) => (
              <div className="savings-target-split-row" key={goal.goal_id}>
                <span>{goal.icon} {goal.name}</span>
                <span>{formatCurrency(goal.monthly_contribution || 0)}</span>
              </div>
            ))}

            {unassignedTarget >= 0 ? (
              <div className="savings-target-split-row">
                <span>Not assigned to a goal</span>
                <span>{formatCurrency(unassignedTarget)}</span>
              </div>
            ) : (
              <p className="savings-target-split-note">
                Your goals plan {formatCurrency(-unassignedTarget)} a month more than your
                target. Raise your target or lower a goal&apos;s monthly amount.
              </p>
            )}

            <div className="savings-target-split-row savings-target-split-total">
              <span>Monthly savings target</span>
              <span>{formatCurrency(savedTarget)}</span>
            </div>

          </div>

        )}

        {savedTarget > 0 && (

          <div className="savings-target-progress">

            <p className="savings-target-progress-text">
              <strong>This month:</strong> saved {formatCurrency(savedThisMonth)} of
              your {formatCurrency(savedTarget)} target
              ({Math.min(Math.round((savedThisMonth / savedTarget) * 100), 100)}%).{" "}
              {savedThisMonth >= savedTarget
                ? "Target reached ✅"
                : `${formatCurrency(savedTarget - savedThisMonth)} to go. Use Add Money on a goal below to save it.`}
            </p>

            <div className="budget-monthly-progress-track-inner">
              <div
                className="budget-monthly-progress-fill badge-healthy"
                style={{ width: `${Math.min((savedThisMonth / savedTarget) * 100, 100)}%` }}
              />
            </div>

          </div>

        )}

        {onboardingGoalTags.length > 0 && (

          <div className="result-section">

            <p className="section-description">
              What you're saving towards (from your sign-up). Tap one to create its
              savings goal, then use Add Money on the goal to save towards it.
            </p>

            <div className="goal-chip-row">

              {onboardingGoalTags.map((goal) => {

                // A savings goal with the same name already exists, so
                // money can already be added to it below
                const created = goals.some(
                  (savingsGoal) => savingsGoal.name.trim().toLowerCase() === goal.goal_type.trim().toLowerCase()
                );

                return created ? (
                  <span className="goal-chip goal-chip-created" key={goal.goal_id}>
                    <span className="material-symbols-outlined" aria-hidden="true">check</span>
                    {goal.goal_type}
                  </span>
                ) : (
                  <button
                    type="button"
                    className="goal-chip goal-chip-button"
                    key={goal.goal_id}
                    onClick={() => {
                      setCreateGoalName(goal.goal_type);
                      setShowCreateModal(true);
                    }}
                  >
                    <span className="material-symbols-outlined" aria-hidden="true">add</span>
                    {goal.goal_type}
                  </button>
                );

              })}

            </div>

          </div>

        )}

      </section>

      <section className="card">

        <div className="savings-goals-header">

          <div>

            <h2>
              <span className="section-icon-badge section-icon-badge-accent"><span className="material-symbols-outlined" aria-hidden="true">flag</span></span>
              Savings Goals
            </h2>

            <p className="section-description">
              Save towards a trip, an emergency fund or anything else. Tap a goal to see its history.
            </p>

          </div>

          <button
            type="button"
            className="predict-button savings-goal-add-button"
            onClick={() => {
              setCreateGoalName("");
              setShowCreateModal(true);
            }}
          >
            ＋ New Savings Goal
          </button>

        </div>

        {error && <p className="form-error">{error}</p>}

        {loading ? (

          <p className="section-description">Loading...</p>

        ) : goals.length === 0 ? (

          <div className="savings-goal-empty">

            <div className="savings-goal-empty-icon">🪙</div>

            <p className="savings-goal-empty-title">No savings goals yet</p>

            <p className="savings-goal-empty-text">
              Create one above to start tracking your progress towards
              something specific.
            </p>

          </div>

        ) : (

          <div className="savings-goals-grid">

            {goals.map((goal) => {

              // total_contributed never regresses when money is spent
              // from the goal, unlike saved_amount - so progress here
              // reflects whether the target was ever reached, not the
              // current spendable balance.
              const totalContributed = goal.total_contributed ?? goal.saved_amount;
              const totalUsed = goal.total_used ?? 0;
              const hasUsage = totalUsed > 0;

              const progress = goal.target_amount > 0
                ? Math.min(totalContributed / goal.target_amount, 1)
                : 0;

              // Once a goal has reached its target, pausing/closing
              // no longer make sense - the only actions left are
              // marking it Complete (kept its money and history as
              // they are) or Delete.
              const hasReachedTarget = progress >= 1;

              return (

                <div
                  className="savings-goal-card savings-goal-card-clickable"
                  key={goal.goal_id}
                  onClick={() => setViewingGoal(goal)}
                >

                  <div className="savings-goal-card-header">

                    <span className="savings-goal-icon-badge">
                      <span className="material-symbols-outlined" aria-hidden="true">{goalSymbol(goal.icon)}</span>
                    </span>

                    <div className="savings-goal-card-title-group">

                      <span className="savings-goal-card-title">{goal.name}</span>

                      <span className="savings-goal-card-subtitle">
                        {progress >= 1 ? (
                          <>
                            {goal.status === "Completed" ? "Goal completed" : "Goal reached"} ·{" "}
                            {formatCurrency(totalContributed)} saved
                          </>
                        ) : (
                          <>{formatCurrency(totalContributed)} of{" "}
                          {formatCurrency(goal.target_amount)} saved</>
                        )}
                      </span>

                      {hasUsage && (
                        <span className="savings-goal-card-used-note">
                          {formatCurrency(goal.saved_amount)}{" "}
                          {goal.status === "Completed" ? "available to use" : "available"} ·{" "}
                          {formatCurrency(totalUsed)} used
                        </span>
                      )}

                    </div>

                    {STATUS_BADGE[goal.status] && (
                      <span className="savings-goal-status-badge">
                        <span className="material-symbols-outlined" aria-hidden="true">{STATUS_BADGE[goal.status].icon}</span>
                        {STATUS_BADGE[goal.status].label}
                      </span>
                    )}

                    <span className="savings-goal-progress-pill">
                      {(progress * 100).toFixed(1)}% complete
                    </span>

                  </div>

                  <div className="savings-goal-track">
                    <div
                      className="savings-goal-fill"
                      style={{ width: `${progress * 100}%` }}
                    />
                  </div>

                  <div className="savings-goal-meta">

                    {goal.target_date && (
                      <span className="savings-goal-meta-chip">
                        <span className="material-symbols-outlined" aria-hidden="true">calendar_month</span>
                        {formatMonthLabel(goal.target_date)}
                      </span>
                    )}

                    {goal.status === "Active" && goal.contribution_amount > 0 && typeof goal.period_remaining === "number" && (

                      goal.period_remaining > 0 ? (
                        <span className="savings-goal-meta-chip savings-goal-meta-chip-accent">
                          <span className="material-symbols-outlined" aria-hidden="true">hourglass_top</span>
                          {formatCurrency(goal.period_remaining)} remaining{" "}
                          {FREQUENCY_PERIOD_PHRASE[goal.contribution_frequency] || "this month"}
                        </span>
                      ) : (
                        <span className="savings-goal-meta-chip">
                          <span className="material-symbols-outlined" aria-hidden="true">check_circle</span>
                          Contribution complete{" "}
                          {FREQUENCY_PERIOD_PHRASE[goal.contribution_frequency] || "this month"}
                        </span>
                      )

                    )}

                  </div>

                  <div
                    className="savings-goal-card-actions"
                    onClick={(event) => event.stopPropagation()}
                  >

                    {goal.status === "Closed" ? (

                      <p className="savings-goal-finished-note savings-goal-finished-note-closed">
                        <span className="material-symbols-outlined" aria-hidden="true">{STATUS_BADGE.Closed.icon}</span>
                        This goal is closed.
                      </p>

                    ) : goal.status === "Completed" ? (

                      <button
                        type="button"
                        className="predict-button try-plan-button savings-goal-primary-action savings-goal-completed-action"
                        disabled
                      >
                        <span className="material-symbols-outlined" aria-hidden="true">check_circle</span>
                        Goal Completed
                      </button>

                    ) : (

                      <button
                        type="button"
                        className="predict-button savings-goal-primary-action"
                        onClick={() => setContributingGoal(goal)}
                      >
                        + Add Money
                      </button>

                    )}

                    <div className="savings-goal-secondary-actions">

                      {goal.status !== "Closed" && (

                        <button
                          type="button"
                          className="text-button"
                          onClick={() => setEditingGoal(goal)}
                        >
                          Edit
                        </button>

                      )}

                      <div className="savings-goal-more-wrapper">

                        <button
                          type="button"
                          className="text-button"
                          onClick={(event) => {
                            if (openMenuGoalId === goal.goal_id) {
                              closeMenu();
                              return;
                            }
                            const rect = event.currentTarget.getBoundingClientRect();
                            setOpenMenuGoalId(goal.goal_id);
                            setMenuPosition(null);
                            setMenuTriggerRect({
                              top: rect.top,
                              bottom: rect.bottom,
                              right: rect.right
                            });
                          }}
                        >
                          More
                        </button>

                        {openMenuGoalId === goal.goal_id && createPortal(

                          <div
                            className="savings-goal-more-menu"
                            style={
                              menuPosition
                                ? { top: menuPosition.top, left: menuPosition.left }
                                : { top: 0, left: -9999, visibility: "hidden" }
                            }
                            ref={menuRef}
                          >

                            {goal.status === "Active" && !hasReachedTarget && (

                              <>

                                <button
                                  type="button"
                                  onClick={() => { handlePauseToggle(goal); closeMenu(); }}
                                >
                                  <span className="material-symbols-outlined" aria-hidden="true">pause_circle</span>
                                  Pause Contributions
                                </button>

                                <button
                                  type="button"
                                  onClick={() => { setFinishingGoal(goal); closeMenu(); }}
                                >
                                  <span className="material-symbols-outlined" aria-hidden="true">block</span>
                                  Close Goal
                                </button>

                              </>

                            )}

                            {goal.status === "Paused" && (

                              <>

                                <button
                                  type="button"
                                  onClick={() => { handlePauseToggle(goal); closeMenu(); }}
                                >
                                  <span className="material-symbols-outlined" aria-hidden="true">play_circle</span>
                                  Resume Contributions
                                </button>

                                <button
                                  type="button"
                                  onClick={() => { setFinishingGoal(goal); closeMenu(); }}
                                >
                                  <span className="material-symbols-outlined" aria-hidden="true">block</span>
                                  Close Goal
                                </button>

                              </>

                            )}

                            {goal.status === "Completed" && (

                              <button
                                type="button"
                                onClick={() => { setContributingGoal(goal); closeMenu(); }}
                              >
                                <span className="material-symbols-outlined" aria-hidden="true">add_circle</span>
                                Add More Money
                              </button>

                            )}

                            <button
                              type="button"
                              className="savings-goal-more-menu-danger"
                              onClick={() => { setDeletingGoal(goal); closeMenu(); }}
                            >
                              <span className="material-symbols-outlined" aria-hidden="true">delete</span>
                              Delete Goal
                            </button>

                          </div>,

                          document.body

                        )}

                      </div>

                    </div>

                  </div>

                </div>

              );

            })}

          </div>

        )}

      </section>


      {showCreateModal && (

        <CreateSavingsGoalModal
          userId={user.user_id}
          initialName={createGoalName}
          onClose={() => setShowCreateModal(false)}
          onSaved={() => {
            setShowCreateModal(false);
            loadGoals();
          }}
        />

      )}

      {editingGoal && (

        <CreateSavingsGoalModal
          userId={user.user_id}
          initialGoal={editingGoal}
          onClose={() => setEditingGoal(null)}
          onSaved={() => {
            setEditingGoal(null);
            loadGoals();
          }}
        />

      )}

      {contributingGoal && (

        <ContributeModal
          userId={user.user_id}
          goal={contributingGoal}
          onClose={() => setContributingGoal(null)}
          onSaved={() => {
            setContributingGoal(null);
            loadGoals();
          }}
        />

      )}

      {viewingGoal && (

        <GoalDetailsModal
          userId={user.user_id}
          goal={viewingGoal}
          onClose={() => setViewingGoal(null)}
          onAddMoney={() => {
            setContributingGoal(viewingGoal);
            setViewingGoal(null);
          }}
        />

      )}

      {deletingGoal && (

        <DeleteConfirmModal
          title={`Delete ${deletingGoal.name}?`}
          message={`This will permanently delete this goal and its full contribution history. ${formatCurrency(deletingGoal.saved_amount)} of progress will be lost. This cannot be undone.`}
          onClose={() => setDeletingGoal(null)}
          onConfirm={handleDelete}
          deleting={deleting}
        />

      )}

      {finishingGoal && (

        <FinishGoalModal
          userId={user.user_id}
          goal={finishingGoal}
          otherGoals={goals.filter(
            (g) => g.goal_id !== finishingGoal.goal_id
              && (g.status === "Active" || g.status === "Paused")
          )}
          onClose={() => setFinishingGoal(null)}
          onSaved={() => {
            setFinishingGoal(null);
            loadGoals();
          }}
        />

      )}

    </div>

  );

}

export default SavingsGoals;
