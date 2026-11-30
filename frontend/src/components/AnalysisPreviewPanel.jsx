import { useEffect, useState } from "react";
import { Link } from "react-router-dom";

import { apiRequest } from "../api";
import { splitFundingSource, getCategoryMeta } from "./CategoryDonutCard";
import { formatCurrency, formatMonthLabel } from "../pages/aiAnalysisShared";
import LoadingSpinner from "./LoadingSpinner";

// A quick look at what the selected month's data actually looks like before running the model on
// it.
const shortAmount = (amount) =>
  amount >= 1000 ? `RM${(amount / 1000).toFixed(amount >= 10000 ? 0 : 1)}k` : `RM${Math.round(amount)}`;

function AnalysisPreviewPanel({ userId, month, onReadinessChange }) {
  const [expenses, setExpenses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [savingsTarget, setSavingsTarget] = useState(null);

  // Without a savings target the savings rate counts as 0%, so the user is told before running.
  useEffect(() => {
    apiRequest(`/preferences?user_id=${userId}`)
      .then((data) => setSavingsTarget(Number(data.savings_goal) || 0))
      .catch(() => setSavingsTarget(null));
  }, [userId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- standard fetch-on-mount/month-change pattern
    setLoading(true);

    // Income too, so Monthly Analysis can tell the user what is missing before they press Analyse
    Promise.all([
      apiRequest(`/expenses?user_id=${userId}&month=${month}&type=Expense`)
        .then((data) => data.expenses)
        .catch(() => []),
      apiRequest(`/expenses?user_id=${userId}&month=${month}&type=Income`)
        .then((data) => data.expenses.length)
        .catch(() => 0)
    ])
      .then(([monthExpenses, monthIncomeCount]) => {
        setExpenses(monthExpenses);
        onReadinessChange?.({ hasExpenses: monthExpenses.length > 0, hasIncome: monthIncomeCount > 0 });
      })
      .finally(() => setLoading(false));

    // eslint-disable-next-line react-hooks/exhaustive-deps -- reloads when the user or month changes
  }, [userId, month]);

  if (loading) {
    return <LoadingSpinner text="Loading your spending data..." />;
  }

  const categoryTotals = {};

  expenses.forEach((expense) => {
    const { incomeFunded } = splitFundingSource(expense);
    if (incomeFunded > 0) {
      categoryTotals[expense.category] = (categoryTotals[expense.category] || 0) + incomeFunded;
    }
  });

  const categoryEntries = Object.entries(categoryTotals).sort((a, b) => b[1] - a[1]);
  const totalSpending = categoryEntries.reduce((sum, [, amount]) => sum + amount, 0);
  const topCategory = categoryEntries[0] || null;
  const maxCategoryAmount = topCategory ? topCategory[1] : 0;
  const hasData = expenses.length > 0;

  return (
    <>
      {savingsTarget === 0 && (
        <div className="data-availability-card data-availability-card-empty savings-target-notice">
          <p className="data-availability-title">
            <span className="material-symbols-outlined" aria-hidden="true">savings</span>
            No Monthly Savings Target Set
          </p>
          <p className="section-description">
            Your savings rate will be counted as 0%, even if money is left over, which can make
            the result look worse. <Link to="/savings-goals">Set a monthly savings target</Link>{" "}
            on the Savings Goals page before running the analysis.
          </p>
        </div>
      )}
      <div className={`data-availability-card ${hasData ? "data-availability-card-ready" : "data-availability-card-empty"}`}>
        <p className="data-availability-title">
          <span className="material-symbols-outlined" aria-hidden="true">{hasData ? "check_circle" : "info"}</span>
          {hasData ? `Data Available for ${formatMonthLabel(month)}` : `No Data for ${formatMonthLabel(month)}`}
        </p>
        <ul className="data-availability-list">
          <li><span className="material-symbols-outlined" aria-hidden="true">receipt_long</span>{expenses.length} transaction{expenses.length === 1 ? "" : "s"}</li>
          <li><span className="material-symbols-outlined" aria-hidden="true">payments</span>Total spending: {formatCurrency(totalSpending)}</li>
          <li><span className="material-symbols-outlined" aria-hidden="true">category</span>{categoryEntries.length} spending categor{categoryEntries.length === 1 ? "y" : "ies"}</li>
          <li>
            <span className="material-symbols-outlined" aria-hidden="true">edit_note</span>
            {hasData
              ? "Data from your logged expenses"
              : "Add this month's expenses to analyse it"
            }
          </li>
        </ul>
      </div>
      {hasData && (
        <div className="card spending-preview-card">
          <h3>
            <span className="section-icon-badge section-icon-badge-accent">
              <span className="material-symbols-outlined" aria-hidden="true">bar_chart</span>
            </span>
            Monthly Spending Preview
          </h3>
          <div className="spending-preview-stats">
            <div className="spending-preview-stat">
              <span className="spending-preview-stat-label">Total Spending</span>
              <span className="spending-preview-stat-value">{formatCurrency(totalSpending)}</span>
            </div>
            <div className="spending-preview-stat">
              <span className="spending-preview-stat-label">Top Category</span>
              <span className="spending-preview-stat-value">
                {topCategory
                  ? `${getCategoryMeta(topCategory[0]).label} (${formatCurrency(topCategory[1])})`
                  : "—"
                }
              </span>
            </div>
            <div className="spending-preview-stat">
              <span className="spending-preview-stat-label">Transactions</span>
              <span className="spending-preview-stat-value">{expenses.length}</span>
            </div>
          </div>
          <div className="spending-preview-chart">
            {categoryEntries.slice(0, 6).map(([category, amount]) => {
              const meta = getCategoryMeta(category);

              return (
                <div className="spending-preview-bar-col" key={category}>
                  {/* Full amount on wide screens; a short one (RM1.2k) on phones, where six full
                     amounts run into each other. */}
                  <span className="spending-preview-bar-value">
                    <span className="spending-preview-bar-value-full">{formatCurrency(amount)}</span>
                    <span className="spending-preview-bar-value-short">{shortAmount(amount)}</span>
                  </span>
                  <div className="spending-preview-bar-track">
                    <div
                      className="spending-preview-bar-fill"
                      style={{
                        height: `${maxCategoryAmount > 0 ? (amount / maxCategoryAmount) * 100 : 0}%`,
                        background: meta.color
                      }}
                    />
                  </div>
                  <span className="spending-preview-bar-label" title={meta.label}>{meta.label}</span>
                </div>
              );
            })}
          </div>
          {/* Phones: the same categories as a list, so full names and amounts fit */}
          <ul className="spending-preview-list">
            {categoryEntries.slice(0, 6).map(([category, amount]) => {
              const meta = getCategoryMeta(category);

              return (
                <li className="spending-preview-list-row" key={category}>
                  <span className="spending-preview-list-name">{meta.label}</span>
                  <span className="spending-preview-list-amount">{formatCurrency(amount)}</span>
                  <span className="spending-preview-list-track">
                    <span
                      className="spending-preview-list-fill"
                      style={{
                        display: "block",
                        width: `${maxCategoryAmount > 0 ? (amount / maxCategoryAmount) * 100 : 0}%`,
                        background: meta.color
                      }}
                    />
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </>
  );
}

export default AnalysisPreviewPanel;
