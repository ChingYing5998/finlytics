import { Link } from "react-router-dom";

import CategoryIcon, { GoalIcon } from "./CategoryIcon";
import { getCategoryMeta } from "./CategoryDonutCard";
import { formatCurrency } from "../pages/aiAnalysisShared";

// Dashboard cards for this month's budget progress and the user's
// savings goals. Both use data the Dashboard already loads (/budgets
// and /dashboard's savings_goals), so they add no extra requests.

const MAX_ROWS = 5;

const BUDGET_STATUS_COLOURS = {
  "Over Budget": "var(--danger)",
  "Approaching Limit": "var(--warning)",
  "Within Budget": "var(--success)"
};

const formatTargetDate = (isoDate) => {

  if (!isoDate) return null;

  const date = new Date(`${isoDate}T00:00:00`);

  if (Number.isNaN(date.getTime())) return null;

  return date.toLocaleDateString(undefined, { month: "short", year: "numeric" });

};

export function BudgetProgressCard({ budgetData }) {

  const budgeted = (budgetData?.categories || [])
    .filter((category) => category.budget_amount > 0)
    .map((category) => ({
      ...category,
      used: category.actual_amount / category.budget_amount
    }))
    // Closest to (or over) the limit first - those need attention
    .sort((a, b) => b.used - a.used);

  const totalUsed = budgetData?.total_budget > 0
    ? budgetData.total_actual / budgetData.total_budget
    : 0;

  return (

    <div className="card">

      <div className="card-header-row">
        <h3>
          <span className="section-icon-badge section-icon-badge-accent">
            <span className="material-symbols-outlined" aria-hidden="true">account_balance_wallet</span>
          </span>
          Budget Progress
        </h3>
        {budgeted.length > 0 && (
          <Link to="/budgets" className="card-header-link">View Budgets →</Link>
        )}
      </div>

      {!budgetData ? (

        <p className="section-description">Loading...</p>

      ) : budgeted.length === 0 ? (

        <div className="dashboard-empty-state">
          <p>No budgets set for this month yet.</p>
          <Link to="/budgets" className="predict-button dashboard-link-button">
            Set a Budget →
          </Link>
        </div>

      ) : (

        <>

          <p className="dashboard-progress-summary">
            {formatCurrency(budgetData.total_actual)} of {formatCurrency(budgetData.total_budget)} used
            {" "}({Math.round(totalUsed * 100)}%)
          </p>

          <ul className="dashboard-progress-list">

            {budgeted.slice(0, MAX_ROWS).map((category) => {

              const meta = getCategoryMeta(category.category);
              const colour = BUDGET_STATUS_COLOURS[category.status] || "var(--accent)";

              return (

                <li className="dashboard-progress-row" key={category.category}>

                  <div className="dashboard-progress-top">
                    <span className="dashboard-progress-label">
                      <CategoryIcon category={category.category} size={26} />
                      {meta.label}
                    </span>
                    <span className="dashboard-progress-amount">
                      {formatCurrency(category.actual_amount)} / {formatCurrency(category.budget_amount)}
                    </span>
                  </div>

                  <div className="probability-bar-track dashboard-progress-track">
                    <div
                      className="probability-bar-fill"
                      style={{ width: `${Math.min(category.used, 1) * 100}%`, background: colour }}
                    />
                  </div>

                  <span className="dashboard-progress-status" style={{ color: colour }}>
                    {category.status === "Over Budget"
                      ? `Over by ${formatCurrency(category.actual_amount - category.budget_amount)}`
                      : `${Math.round(category.used * 100)}% used`}
                  </span>

                </li>

              );

            })}

          </ul>

        </>

      )}

    </div>

  );

}

export function SavingsGoalsCard({ goals }) {

  const activeGoals = (goals || []).filter((goal) => goal.status !== "Completed");
  const completedCount = (goals || []).length - activeGoals.length;

  return (

    <div className="card">

      <div className="card-header-row">
        <h3>
          <span className="section-icon-badge section-icon-badge-accent">
            <span className="material-symbols-outlined" aria-hidden="true">savings</span>
          </span>
          Savings Goals
        </h3>
        {activeGoals.length > 0 && (
          <Link to="/savings-goals" className="card-header-link">View Goals →</Link>
        )}
      </div>

      {activeGoals.length === 0 ? (

        <div className="dashboard-empty-state">
          <p>
            {completedCount > 0
              ? `All ${completedCount} of your goals are complete. Set a new one to keep saving.`
              : "No savings goals yet."}
          </p>
          <Link to="/savings-goals" className="predict-button dashboard-link-button">
            Create a Goal →
          </Link>
        </div>

      ) : (

        <ul className="dashboard-progress-list">

          {activeGoals.slice(0, MAX_ROWS).map((goal) => {

            const progress = goal.target_amount > 0 ? goal.saved_amount / goal.target_amount : 0;
            const targetDate = formatTargetDate(goal.target_date);

            return (

              <li className="dashboard-progress-row" key={goal.goal_id}>

                <div className="dashboard-progress-top">
                  <span className="dashboard-progress-label">
                    <GoalIcon emoji={goal.icon} size={26} />
                    {goal.name}
                  </span>
                  <span className="dashboard-progress-amount">
                    {formatCurrency(goal.saved_amount)} / {formatCurrency(goal.target_amount)}
                  </span>
                </div>

                <div className="probability-bar-track dashboard-progress-track">
                  <div
                    className="probability-bar-fill"
                    style={{ width: `${Math.min(Math.max(progress, 0), 1) * 100}%`, background: "var(--accent)" }}
                  />
                </div>

                <span className="dashboard-progress-status">
                  {Math.round(progress * 100)}% saved{targetDate ? ` · target ${targetDate}` : ""}
                </span>

              </li>

            );

          })}

        </ul>

      )}

    </div>

  );

}
