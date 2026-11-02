import { useEffect, useRef, useState } from "react";

import { apiRequest } from "../api";
import { useAuth } from "../context/useAuth";
import MonthNav, { getCurrentMonthStr, shiftMonthStr } from "../components/MonthNav";
import BudgetsHeroIllustration from "../components/BudgetsHeroIllustration";
import CreateEditBudgetModal from "../components/CreateEditBudgetModal";
import BudgetVsActualChart from "../components/BudgetVsActualChart";
import BudgetHistoryModal from "../components/BudgetHistoryModal";
import DeleteConfirmModal from "../components/DeleteConfirmModal";
import { formatCurrency, formatMonthLabel } from "./aiAnalysisShared";
import CategoryIcon from "../components/CategoryIcon";
import { categoryLabel } from "../components/categorySymbols";
import "../App.css";


// Table cells sit under "(RM)" headers, so just the number, e.g. 1,234.50
const formatAmount = (amount) =>
  Number(amount).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });


const STATUS_META = {
  "Over Budget": { icon: "cancel", badgeClass: "badge-unhealthy" },
  "Approaching Limit": { icon: "warning", badgeClass: "badge-moderate" },
  "Within Budget": { icon: "check_circle", badgeClass: "badge-healthy" },
  "No Budget Set": { icon: "remove", badgeClass: "" }
};

const displayName = categoryLabel;


function Budgets() {

  const { user } = useAuth();

  const [month, setMonth] = useState(getCurrentMonthStr());
  const [categories, setCategories] = useState([]);
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [chartRange, setChartRange] = useState("this");
  const [prevSummary, setPrevSummary] = useState(null);
  const [prevLoading, setPrevLoading] = useState(false);

  const [modalState, setModalState] = useState(null);
  const [showHistory, setShowHistory] = useState(false);
  const [confirmAction, setConfirmAction] = useState(null);
  const [confirming, setConfirming] = useState(false);
  const [clearingCategory, setClearingCategory] = useState(null);
  const [statusFilter, setStatusFilter] = useState(null);

  const categoryTableRef = useRef(null);

  const jumpToCategoryStatus = (status) => {
    setStatusFilter(status);
    categoryTableRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };


  const loadBudgets = () => {

    setLoading(true);
    setError("");

    Promise.all([
      apiRequest(`/categories?user_id=${user.user_id}&type=Expense`),
      apiRequest(`/budgets?user_id=${user.user_id}&month=${month}`)
    ])
      .then(([categoryData, data]) => {
        setCategories(categoryData.categories);
        setSummary(data);
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));

  };

  // eslint-disable-next-line react-hooks/set-state-in-effect -- standard fetch-on-mount/month-change pattern
  useEffect(loadBudgets, [user.user_id, month]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- keeps the dropdown in sync with the month being viewed
    setChartRange("this");
    setPrevSummary(null);
    setStatusFilter(null);
  }, [month]);

  useEffect(() => {

    if (chartRange !== "last" || prevSummary !== null || prevLoading) return;

    // eslint-disable-next-line react-hooks/set-state-in-effect -- lazy-loads last month's data only once "Last Month" is picked
    setPrevLoading(true);

    const prevMonth = shiftMonthStr(month, -1);

    apiRequest(`/budgets?user_id=${user.user_id}&month=${prevMonth}`)
      .then(setPrevSummary)
      .catch(() => setPrevSummary({ categories: [] }))
      .finally(() => setPrevLoading(false));

  }, [chartRange, prevSummary, prevLoading, month, user.user_id]);


  const categoryMeta = (name) => {

    const match = categories.find((category) => category.name === name);

    return match
      ? { label: displayName(match.name), icon: match.icon || "📦" }
      : { label: displayName(name), icon: "📦" };

  };

  const sortedRows = summary
    ? [...summary.categories].sort((a, b) => {
        if (a.category === "Others" || a.category === "Other") return 1;
        if (b.category === "Others" || b.category === "Other") return -1;
        return displayName(a.category).localeCompare(displayName(b.category));
      })
    : [];

  const withinCount = sortedRows.filter((r) => r.status === "Within Budget").length;
  const approachingCount = sortedRows.filter((r) => r.status === "Approaching Limit").length;
  const overCount = sortedRows.filter((r) => r.status === "Over Budget").length;
  const budgetedCount = withinCount + approachingCount + overCount;

  const tableRows = statusFilter ? sortedRows.filter((r) => r.status === statusFilter) : sortedRows;

  const totalBudget = summary?.total_budget || 0;
  const totalActual = summary?.total_actual || 0;

  // A budget is a limit for the categories it's set on, so only
  // spending in those categories counts against it - spending in
  // categories without a budget is shown separately, not as overspend
  const budgetedSpent = sortedRows
    .filter((row) => row.budget_amount > 0)
    .reduce((sum, row) => sum + row.actual_amount, 0);
  const unbudgetedSpent = Math.max(totalActual - budgetedSpent, 0);
  const remaining = totalBudget - budgetedSpent;
  const utilisation = totalBudget > 0 ? budgetedSpent / totalBudget : 0;
  const monthLabel = formatMonthLabel(month);

  const income = summary?.income || 0;
  const savingsTarget = summary?.savings_target || 0;
  const availableToSpend = summary?.available_to_spend ?? income - savingsTarget;
  const unbudgetedAmount = summary?.unbudgeted_amount ?? availableToSpend - totalBudget;

  const currentValuesForModal = () => {

    const values = {};

    for (const row of summary?.categories || []) {
      if (row.budget_amount > 0) values[row.category] = String(row.budget_amount);
    }

    return values;

  };


  const chartRows = chartRange === "last" ? (prevSummary?.categories || []) : sortedRows;


  const insights = [];

  if (summary) {

    const overRows = sortedRows
      .filter((r) => r.status === "Over Budget")
      .sort((a, b) => (b.actual_amount - b.budget_amount) - (a.actual_amount - a.budget_amount));

    const approachingRows = sortedRows
      .filter((r) => r.status === "Approaching Limit")
      .sort((a, b) => (b.actual_amount / b.budget_amount) - (a.actual_amount / a.budget_amount));

    overRows.forEach((row) => {

      const meta = categoryMeta(row.category);
      const overAmount = row.actual_amount - row.budget_amount;
      const percent = ((row.actual_amount / row.budget_amount) * 100).toFixed(1);

      insights.push({
        icon: "cancel", tone: "danger",
        title: `${meta.label} is ${formatCurrency(overAmount)} over your budget.`,
        detail: `You have spent ${formatCurrency(row.actual_amount)}, which is ${percent}% of your budget (${formatCurrency(row.budget_amount)}). Consider reducing discretionary spending.`
      });

    });

    approachingRows.forEach((row) => {

      const meta = categoryMeta(row.category);
      const percent = ((row.actual_amount / row.budget_amount) * 100).toFixed(1);

      insights.push({
        icon: "warning", tone: "warning",
        title: `${meta.label} is at ${percent}% of your budget.`,
        detail: `You have spent ${formatCurrency(row.actual_amount)} of ${formatCurrency(row.budget_amount)}. You are close to your limit.`
      });

    });

    if (totalBudget > 0) {

      insights.push(
        remaining >= 0
          ? {
              icon: "check_circle", tone: "success",
              title: "Overall spending is within your monthly budget.",
              detail: `You still have ${formatCurrency(remaining)} remaining for this month (${(utilisation * 100).toFixed(1)}% used). Keep up the good progress!`
            }
          : {
              icon: "cancel", tone: "danger",
              title: "You're over your total monthly budget.",
              detail: `You've spent ${formatCurrency(budgetedSpent)} of ${formatCurrency(totalBudget)} budgeted (${(utilisation * 100).toFixed(1)}% used). Consider adjusting your spending for the rest of the month.`
            }
      );

    }

    else {
      insights.push({
        icon: "lightbulb", tone: "info",
        title: "No budget set yet.",
        detail: "Set a budget for your categories to start tracking your spending."
      });
    }

  }


  const handleCopyPreviousMonth = async () => {

    setConfirming(true);
    setError("");

    try {

      const prevMonth = shiftMonthStr(month, -1);
      const prevData = await apiRequest(`/budgets?user_id=${user.user_id}&month=${prevMonth}`);

      for (const row of prevData.categories) {

        if (row.budget_amount > 0) {

          await apiRequest("/budgets", {
            method: "POST",
            body: JSON.stringify({
              user_id: user.user_id, month, category: row.category, budget_amount: row.budget_amount
            })
          });

        }

      }

      loadBudgets();
      setConfirmAction(null);

    }

    catch (err) {

      setError(err.message);

    }

    finally {

      setConfirming(false);

    }

  };


  const handleResetBudgets = async () => {

    setConfirming(true);
    setError("");

    try {

      await apiRequest(`/budgets?user_id=${user.user_id}&month=${month}`, { method: "DELETE" });

      loadBudgets();
      setConfirmAction(null);

    }

    catch (err) {

      setError(err.message);

    }

    finally {

      setConfirming(false);

    }

  };


  const handleClearCategoryBudget = async () => {

    if (!clearingCategory) return;

    setError("");
    setConfirming(true);

    try {

      await apiRequest("/budgets", {
        method: "POST",
        body: JSON.stringify({ user_id: user.user_id, month, category: clearingCategory.category, budget_amount: 0 })
      });

      loadBudgets();
      setClearingCategory(null);

    }

    catch (err) {

      setError(err.message);

    }

    finally {

      setConfirming(false);

    }

  };


  return (

    <div className="budgets-page">

      <div className="dashboard-header budgets-hero">

        <div className="budgets-hero-main">

          <div>
            <h1 className="dashboard-title">Budgets</h1>
            <p className="dashboard-header-sub">Plan and manage your monthly spending.</p>
          </div>

          <div className="budgets-hero-controls">

            <MonthNav month={month} onChange={setMonth} />

            <button type="button" className="predict-button dashboard-header-action-button" onClick={() => setModalState({})}>
              {totalBudget > 0 ? (
                <><span className="material-symbols-outlined button-icon" aria-hidden="true">edit</span>Edit Budget</>
              ) : (
                <><span className="material-symbols-outlined button-icon" aria-hidden="true">add</span>Create Budget</>
              )}
            </button>

          </div>

        </div>

        <div className="budgets-hero-illustration">
          <BudgetsHeroIllustration />
        </div>

      </div>

      {error && <p className="form-error">{error}</p>}


      <section className="card budget-monthly-card">

        <div className="budget-monthly-header">

          <div className="budget-monthly-header-left">

            <span className="budget-monthly-header-icon" aria-hidden="true">
              <span className="material-symbols-outlined">account_balance_wallet</span>
            </span>

            <div>
              <h2 className="budget-monthly-header-title">Monthly Budget</h2>
              <p className="section-description budget-monthly-header-sub">Track your spending progress for {monthLabel}.</p>
            </div>

          </div>

        </div>

        {loading && !summary ? (

          <p className="section-description">Loading...</p>

        ) : (

          <>

            <div className="budget-plan-card">

              <p className="budget-plan-title">
                <span className="section-icon-badge section-icon-badge-accent">
                  <span className="material-symbols-outlined" aria-hidden="true">event_note</span>
                </span>
                {monthLabel} Plan
              </p>

              <div className="budget-plan-row">
                <span>Income</span>
                <span>{formatCurrency(income)}</span>
              </div>

              <div className="budget-plan-row">
                <span>− Monthly savings target (money to keep)</span>
                <span>{formatCurrency(savingsTarget)}</span>
              </div>

              <div className="budget-plan-row budget-plan-row-total">
                <span>= Available to spend</span>
                <span>{income > 0 ? formatCurrency(availableToSpend) : "—"}</span>
              </div>

              <p className="budget-plan-explain">
                Your savings target is kept aside first. Monthly Analysis also uses it to work out
                your savings rate.
              </p>

              {/* Category budgets are optional spending limits, not money
                  taken away - so they're only checked against what's
                  available, never subtracted from it */}
              {income <= 0 ? (
                <p className="budget-plan-message budget-plan-message-info">
                  <span className="material-symbols-outlined" aria-hidden="true">info</span>
                  No income logged for {monthLabel} yet, so your plan can&apos;t be checked.
                </p>
              ) : totalBudget === 0 ? (
                <p className="budget-plan-message budget-plan-message-neutral">
                  No category budgets set. That&apos;s fine, as budgets are optional limits you can
                  add if you want help controlling a category.
                </p>
              ) : unbudgetedAmount >= 0 ? (
                <p className="budget-plan-message budget-plan-message-ok">
                  <span className="material-symbols-outlined" aria-hidden="true">check_circle</span>
                  Your category limits ({formatCurrency(totalBudget)}) fit within the{" "}
                  {formatCurrency(availableToSpend)} you have to spend.
                </p>
              ) : (
                <p className="budget-plan-message budget-plan-message-warning">
                  <span className="material-symbols-outlined" aria-hidden="true">warning</span>
                  Your category limits ({formatCurrency(totalBudget)}) are{" "}
                  {formatCurrency(Math.abs(unbudgetedAmount))} more than the{" "}
                  {formatCurrency(availableToSpend)} you have to spend after saving. Lower some
                  budgets or your savings target to keep your plan realistic.
                </p>
              )}

            </div>

            {totalBudget > 0 ? (

              <>

                <div className="budget-monthly-figures">

                  <div className="budget-monthly-figure">

                    <span className="budget-monthly-figure-icon budget-monthly-figure-icon-spent" aria-hidden="true">
                      <span className="material-symbols-outlined">payments</span>
                    </span>

                    <div>
                      <p className="budget-monthly-figure-amount">{formatCurrency(budgetedSpent)}</p>
                      <p className="budget-monthly-figure-label">Spent</p>
                      <p className="budget-monthly-figure-sub">of {formatCurrency(totalBudget)} budgeted</p>
                    </div>

                  </div>

                  <div className="budget-monthly-figure-divider" />

                  <div className="budget-monthly-figure">

                    <span className="budget-monthly-figure-icon budget-monthly-figure-icon-remaining" aria-hidden="true">
                      <span className="material-symbols-outlined">money_bag</span>
                    </span>

                    <div>
                      <p className={`budget-monthly-figure-amount ${remaining < 0 ? "budget-monthly-figure-amount-negative" : ""}`}>
                        {remaining < 0 ? `-${formatCurrency(Math.abs(remaining))}` : formatCurrency(remaining)}
                      </p>
                      <p className="budget-monthly-figure-label">Remaining</p>
                      <p className="budget-monthly-figure-sub">Total Budget: {formatCurrency(totalBudget)}</p>
                    </div>

                  </div>

                </div>

                <div className="budget-monthly-progress-row">

                  <div className="budget-monthly-progress-track">

                    <div className="budget-monthly-progress-track-inner">
                      <div
                        className={`budget-monthly-progress-fill ${
                          utilisation > 1 ? "badge-unhealthy" : utilisation >= 0.8 ? "badge-moderate" : "badge-healthy"
                        }`}
                        style={{ width: `${Math.min(utilisation * 100, 100)}%` }}
                      />
                    </div>

                    <span
                      className="budget-monthly-progress-badge"
                      style={{ left: `clamp(18px, ${Math.min(Math.max(utilisation * 100, 0), 100)}%, calc(100% - 18px))` }}
                    >
                      {(utilisation * 100).toFixed(1)}%
                    </span>

                  </div>

                  <span className="budget-summary-percent">{(utilisation * 100).toFixed(1)}% used</span>

                </div>

                <p className="budget-summary-remaining">
                  {remaining >= 0
                    ? `${formatCurrency(remaining)} remaining for this month`
                    : `${formatCurrency(Math.abs(remaining))} over budget`}
                </p>

                {unbudgetedSpent > 0 && (
                  <p className="budget-unbudgeted-note">
                    You also spent {formatCurrency(unbudgetedSpent)} in categories without a budget.
                    It isn&apos;t counted above.
                  </p>
                )}

                <p className="budget-stat-cards-caption">
                  How your {budgetedCount} budgeted {budgetedCount === 1 ? "category is" : "categories are"} doing this month:
                </p>

                <div className="budget-stat-cards-row">

                  <div className="budget-stat-card budget-stat-card-healthy">
                    <button
                      type="button"
                      className="budget-stat-card-chevron"
                      onClick={() => jumpToCategoryStatus("Within Budget")}
                      disabled={withinCount === 0}
                      aria-label="View within-budget categories"
                    >
                      ›
                    </button>
                    <div className="budget-stat-card-top">
                      <span className="budget-stat-card-icon" aria-hidden="true">
                        <span className="material-symbols-outlined">check</span>
                      </span>
                      <div className="budget-stat-card-text">
                        <p className="budget-stat-card-count">{withinCount}<span className="budget-stat-card-of"> of {budgetedCount}</span></p>
                        <p className="budget-stat-card-label">Within Budget</p>
                        <p className="budget-stat-card-sub">Used less than 80% of the limit</p>
                      </div>
                    </div>
                  </div>

                  <div className="budget-stat-card budget-stat-card-moderate">
                    <button
                      type="button"
                      className="budget-stat-card-chevron"
                      onClick={() => jumpToCategoryStatus("Approaching Limit")}
                      disabled={approachingCount === 0}
                      aria-label="View approaching-limit categories"
                    >
                      ›
                    </button>
                    <div className="budget-stat-card-top">
                      <span className="budget-stat-card-icon" aria-hidden="true">
                        <span className="material-symbols-outlined">priority_high</span>
                      </span>
                      <div className="budget-stat-card-text">
                        <p className="budget-stat-card-count">{approachingCount}<span className="budget-stat-card-of"> of {budgetedCount}</span></p>
                        <p className="budget-stat-card-label">Approaching Limit</p>
                        <p className="budget-stat-card-sub">Used 80%-100% of the limit</p>
                      </div>
                    </div>
                  </div>

                  <div className="budget-stat-card budget-stat-card-unhealthy">
                    <button
                      type="button"
                      className="budget-stat-card-chevron"
                      onClick={() => jumpToCategoryStatus("Over Budget")}
                      disabled={overCount === 0}
                      aria-label="View over-budget categories"
                    >
                      ›
                    </button>
                    <div className="budget-stat-card-top">
                      <span className="budget-stat-card-icon" aria-hidden="true">
                        <span className="material-symbols-outlined">close</span>
                      </span>
                      <div className="budget-stat-card-text">
                        <p className="budget-stat-card-count">{overCount}<span className="budget-stat-card-of"> of {budgetedCount}</span></p>
                        <p className="budget-stat-card-label">Over Budget</p>
                        <p className="budget-stat-card-sub">Spent more than the limit</p>
                      </div>
                    </div>
                  </div>

                </div>

              </>

            ) : (

              <div className="budget-empty-summary">
                <p className="budget-empty-summary-label">Spent so far in {monthLabel}</p>
                <p className="budget-empty-summary-amount">{formatCurrency(totalActual)}</p>
                <p>
                  This is your total spending this month. You haven&apos;t set any category budgets,
                  so there are no limits to compare it with. Press <strong>Create Budget</strong> to
                  set a limit for each category.
                </p>
              </div>

            )}

          </>

        )}

      </section>


      <section className="card">

        <div className="category-donut-header">

          <h2>
            <span className="section-icon-badge section-icon-badge-accent">
              <span className="material-symbols-outlined" aria-hidden="true">bar_chart</span>
            </span>
            Budget vs Actual
          </h2>

          <select
            className="simple-select"
            value={chartRange}
            onChange={(event) => setChartRange(event.target.value)}
          >
            <option value="this">This Month</option>
            <option value="last">Last Month</option>
          </select>

        </div>

        {loading && !summary ? (
          <p className="section-description">Loading...</p>
        ) : chartRange === "last" && prevLoading ? (
          <p className="section-description">Loading...</p>
        ) : (
          <BudgetVsActualChart rows={chartRows} />
        )}

      </section>


      <section className="card" ref={categoryTableRef}>

        <div className="card-header-row">
          <h2>
            <span className="section-icon-badge section-icon-badge-accent">
              <span className="material-symbols-outlined" aria-hidden="true">category</span>
            </span>
            Category Budgets
          </h2>
          <button type="button" className="category-budgets-edit-button" onClick={() => setModalState({})}>
            <span className="material-symbols-outlined button-icon" aria-hidden="true">edit</span>
            Edit Budgets
          </button>
        </div>

        {statusFilter && (
          <div className="budget-status-filter-chip">
            Showing: <span className="material-symbols-outlined" aria-hidden="true">{STATUS_META[statusFilter].icon}</span> {statusFilter}
            <button type="button" onClick={() => setStatusFilter(null)} aria-label="Clear filter">✕</button>
          </div>
        )}

        {loading && !summary ? (

          <p className="section-description">Loading...</p>

        ) : sortedRows.length === 0 ? (

          <p className="section-description">No budgets set and no expenses recorded yet.</p>

        ) : tableRows.length === 0 ? (

          <p className="section-description">No categories match this filter.</p>

        ) : (

          <div className="table-scroll-wrap">

          <table className="data-table category-budgets-table">

            <thead>
              <tr>
                <th>Category</th>
                <th>Budget (RM)</th>
                <th>Spent (RM)</th>
                <th>Progress</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>

            <tbody>

              {tableRows.map((row) => {

                const meta = categoryMeta(row.category);
                const statusMeta = STATUS_META[row.status];
                const hasBudget = row.budget_amount > 0;
                const progressPercent = hasBudget
                  ? ((row.actual_amount / row.budget_amount) * 100).toFixed(1)
                  : 0;

                return (

                  <tr key={row.category}>
                    <td>
                      <div className="category-budgets-cell">
                        <CategoryIcon category={row.category} size={32} />
                        <span className="category-budgets-name">{meta.label}</span>
                      </div>
                    </td>
                    <td>{hasBudget ? formatAmount(row.budget_amount) : "—"}</td>
                    <td>{formatAmount(row.actual_amount)}</td>
                    <td>

                      {hasBudget ? (
                        <div className="budget-progress-cell">
                          <div className="probability-bar-track">
                            <div
                              className={`probability-bar-fill ${statusMeta.badgeClass}`}
                              style={{ width: `${Math.min(progressPercent, 100)}%` }}
                            />
                          </div>
                          <span className="budget-progress-percent">{progressPercent}%</span>
                        </div>
                      ) : "—"}

                    </td>
                    <td>
                      <span className={`status-badge ${statusMeta.badgeClass}`}>
                        <span className="material-symbols-outlined" aria-hidden="true">{statusMeta.icon}</span>
                        {row.status}
                      </span>
                    </td>
                    <td>

                      {hasBudget ? (

                        <button
                          type="button"
                          className="table-icon-button table-icon-button-delete"
                          onClick={() => setClearingCategory(row)}
                          aria-label="Clear budget"
                          title="Clear Budget"
                        >
                          <svg xmlns="http://www.w3.org/2000/svg" height="16px" viewBox="0 -960 960 960" width="16px" fill="#6B7280"><path d="M280-120q-33 0-56.5-23.5T200-200v-520h-40v-80h200v-40h240v40h200v80h-40v520q0 33-23.5 56.5T680-120H280Zm400-600H280v520h400v-520ZM360-280h80v-360h-80v360Zm160 0h80v-360h-80v360ZM280-720v520-520Z"/></svg>
                        </button>

                      ) : "—"}

                    </td>
                  </tr>

                );

              })}

            </tbody>

          </table>

          </div>

        )}

      </section>


      <div className="dashboard-grid-row">

        <section className="card">

          <div className="card-header-row">
            <h2>
              <span className="section-icon-badge section-icon-badge-warning">
                <span className="material-symbols-outlined" aria-hidden="true">lightbulb</span>
              </span>
              Budget Insights
            </h2>
          </div>

          {insights.length === 0 ? (

            <p className="section-description">No insights yet. Set a budget to get started.</p>

          ) : (

            <ul className="insight-list">

              {insights.map((insight, index) => (

                <li className={`insight-item insight-item-${insight.tone}`} key={index}>
                  <span className="insight-item-icon">
                    <span className="material-symbols-outlined" aria-hidden="true">{insight.icon}</span>
                  </span>
                  <span className="insight-item-text">
                    <p className="insight-item-title">{insight.title}</p>
                    <p className="insight-item-detail">{insight.detail}</p>
                  </span>
                </li>

              ))}

            </ul>

          )}

        </section>

        <section className="card">

          <h2>
            <span className="section-icon-badge section-icon-badge-accent">
              <span className="material-symbols-outlined" aria-hidden="true">bolt</span>
            </span>
            Quick Actions
          </h2>

          <div className="quick-actions-grid">

            <button type="button" className="quick-action-button" onClick={() => setModalState({})}>
              <span className="quick-action-icon">
                <span className="material-symbols-outlined" aria-hidden="true">add_circle</span>
              </span>
              <span>
                <p className="quick-action-title">Create Budget</p>
                <p className="quick-action-sub">Set or update your monthly budgets.</p>
              </span>
            </button>

            <button type="button" className="quick-action-button" onClick={() => setConfirmAction("copy")}>
              <span className="quick-action-icon">
                <span className="material-symbols-outlined" aria-hidden="true">content_copy</span>
              </span>
              <span>
                <p className="quick-action-title">Copy Previous Month</p>
                <p className="quick-action-sub">Use last month's budgets as a template.</p>
              </span>
            </button>

            <button
              type="button"
              className="quick-action-button"
              onClick={() => setConfirmAction("reset")}
              disabled={totalBudget === 0}
            >
              <span className="quick-action-icon">
                <span className="material-symbols-outlined" aria-hidden="true">restart_alt</span>
              </span>
              <span>
                <p className="quick-action-title">Reset Budgets</p>
                <p className="quick-action-sub">Clear all category budgets.</p>
              </span>
            </button>

            <button type="button" className="quick-action-button" onClick={() => setShowHistory(true)}>
              <span className="quick-action-icon">
                <span className="material-symbols-outlined" aria-hidden="true">history</span>
              </span>
              <span>
                <p className="quick-action-title">View Budget History</p>
                <p className="quick-action-sub">See past month budgets and spend.</p>
              </span>
            </button>

          </div>

        </section>

      </div>


      {modalState && (

        <CreateEditBudgetModal
          userId={user.user_id}
          month={month}
          categories={categories}
          currentValues={currentValuesForModal()}
          recommendedAmounts={summary?.recommended_amounts || {}}
          recommendedRanges={summary?.recommended_ranges || {}}
          recommendationIncome={summary?.recommendation_income || 0}
          recommendationIncomeMonth={summary?.recommendation_income_month || null}
          onClose={() => setModalState(null)}
          onSaved={() => { loadBudgets(); setModalState(null); }}
        />

      )}

      {showHistory && (
        <BudgetHistoryModal userId={user.user_id} onClose={() => setShowHistory(false)} />
      )}

      {confirmAction === "copy" && (

        <DeleteConfirmModal
          title="Copy Previous Month?"
          message="This copies last month's category budgets into this month, overwriting any budgets already set here."
          confirmLabel={confirming ? "Copying..." : "Copy Budgets"}
          onClose={() => setConfirmAction(null)}
          onConfirm={handleCopyPreviousMonth}
          deleting={confirming}
        />

      )}

      {confirmAction === "reset" && (

        <DeleteConfirmModal
          title="Reset Budgets?"
          message={`This clears every category budget set for this month. Your recorded expenses are not affected.`}
          confirmLabel={confirming ? "Resetting..." : "Reset Budgets"}
          onClose={() => setConfirmAction(null)}
          onConfirm={handleResetBudgets}
          deleting={confirming}
        />

      )}

      {clearingCategory && (

        <DeleteConfirmModal
          title="Clear Budget?"
          message="This removes the budget limit for this category this month. Your recorded expenses are not affected."
          details={
            <>
              <p className="delete-confirm-details-category">
                {categoryMeta(clearingCategory.category).label}
              </p>
              <p className="delete-confirm-details-amount">
                {formatCurrency(clearingCategory.budget_amount)} budgeted
              </p>
            </>
          }
          confirmLabel={confirming ? "Clearing..." : "Clear Budget"}
          onClose={() => setClearingCategory(null)}
          onConfirm={handleClearCategoryBudget}
          deleting={confirming}
        />

      )}

    </div>

  );

}

export default Budgets;
