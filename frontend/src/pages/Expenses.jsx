import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";

import { apiRequest } from "../api";
import { useAuth } from "../context/useAuth";
import MonthNav, { getCurrentMonthStr, shiftMonthStr } from "../components/MonthNav";
import AddExpenseModal from "../components/AddExpenseModal";
import DeleteConfirmModal from "../components/DeleteConfirmModal";
import CategoryDonutCard, { splitFundingSource } from "../components/CategoryDonutCard";
import { formatMonthLabel } from "./aiAnalysisShared";
import CategoryIcon from "../components/CategoryIcon";
import { categoryLabel } from "../components/categorySymbols";
import "../App.css";

const displayName = categoryLabel;

const isCatchAll = (name) => name === "Others" || name === "Other";

const formatCurrency2 = (amount) =>
  `RM${Number(amount).toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  })}`;

const SORT_COMPARATORS = {
  date_desc: (a, b) => b.expense_date.localeCompare(a.expense_date),
  date_asc: (a, b) => a.expense_date.localeCompare(b.expense_date),
  amount_desc: (a, b) => b.amount - a.amount,
  amount_asc: (a, b) => a.amount - b.amount
};

const MONTH_PATTERN = /^\d{4}-\d{2}$/;

function Expenses() {
  const { user } = useAuth();

  // "View All Transactions" from the Dashboard's day panel links here with ?month=YYYY-MM so the
  // month the user was already looking at carries over, instead of silently resetting to the
  // current month.
  const [searchParams] = useSearchParams();
  const requestedMonth = searchParams.get("month");

  const [selectedMonth, setSelectedMonth] = useState(
    MONTH_PATTERN.test(requestedMonth) ? requestedMonth : getCurrentMonthStr()
  );

  const [categoriesByType, setCategoriesByType] = useState({ Expense: [], Income: [] });
  const [categoriesLoading, setCategoriesLoading] = useState(true);
  const [budgetData, setBudgetData] = useState(null);

  // Shared with Dashboard's "haven't set a budget yet" tip.
  const expenseBudgetTipStorageKey = `finlytics_expense_budget_tip_shown_${user.user_id}`;
  const [expenseBudgetTipShown, setExpenseBudgetTipShown] = useState(() => {
    try {
      const stored = localStorage.getItem(expenseBudgetTipStorageKey);
      return stored ? JSON.parse(stored) : {};
    } catch {
      return {};
    }
  });
  const [expenseBudgetTipMonth, setExpenseBudgetTipMonth] = useState(null);

  const markExpenseBudgetTipShown = (month) => {
    setExpenseBudgetTipShown((current) => {
      if (current[month]) return current;

      const next = { ...current, [month]: true };

      try {
        localStorage.setItem(expenseBudgetTipStorageKey, JSON.stringify(next));
      } catch {
        // Best-effort, same as everywhere else this pattern is used.
      }

      return next;
    });
  };

  const [savingsGoals, setSavingsGoals] = useState([]);
  const [modalState, setModalState] = useState(null);
  const [deletingExpense, setDeletingExpense] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [activeType, setActiveType] = useState("Expense");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [sourceFilter, setSourceFilter] = useState("");
  const [sortBy, setSortBy] = useState("date_desc");
  const [searchQuery, setSearchQuery] = useState("");
  const [page, setPage] = useState(1);
  const PAGE_SIZE = 10;
  const [expenses, setExpenses] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  // All of this month's Expense-type transactions, unfiltered.
  const [monthExpenses, setMonthExpenses] = useState([]);
  const [prevMonthExpenses, setPrevMonthExpenses] = useState(null);
  const [donutRange, setDonutRange] = useState("this");

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- standard fetch-on-mount pattern
    setCategoriesLoading(true);

    Promise.all([
      apiRequest(`/categories?user_id=${user.user_id}&type=Expense`),
      apiRequest(`/categories?user_id=${user.user_id}&type=Income`)
    ])
      .then(([expenseData, incomeData]) => {
        setCategoriesByType({ Expense: expenseData.categories, Income: incomeData.categories });
      })
      .finally(() => setCategoriesLoading(false));
  }, [user.user_id]);

  // Only fetched for the "no budget yet" tip below - this page doesn't otherwise need budget data
  // (Budget vs Actual lives on its own page).
  useEffect(() => {
    apiRequest(`/budgets?user_id=${user.user_id}&month=${selectedMonth}`)
      .then((data) => setBudgetData(data))
      .catch(() => setBudgetData(null));
  }, [user.user_id, selectedMonth]);

  const categories = categoriesByType[activeType] || [];

  const loadSavingsGoals = () => {
    apiRequest(`/savings-goals?user_id=${user.user_id}`)
      .then((data) => setSavingsGoals(data.goals))
      .catch(() => setSavingsGoals([]));
  };

  useEffect(loadSavingsGoals, [user.user_id]);

  const loadExpenses = () => {
    setLoading(true);
    setError("");

    const params = new URLSearchParams({
      user_id: user.user_id,
      type: activeType,
      month: selectedMonth
    });

    if (categoryFilter) params.set("category", categoryFilter);

    apiRequest(`/expenses?${params.toString()}`)
      .then((data) => {
        setExpenses(data.expenses);
        setTotal(data.total);
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  };

  // eslint-disable-next-line react-hooks/set-state-in-effect -- loadExpenses is also called directly after add/edit/delete
  useEffect(loadExpenses, [user.user_id, activeType, selectedMonth, categoryFilter]);

  // eslint-disable-next-line react-hooks/set-state-in-effect -- reset to page 1 whenever the visible result set changes
  useEffect(() => setPage(1), [activeType, selectedMonth, categoryFilter, sourceFilter, sortBy, searchQuery]);

  const loadMonthExpenses = () => {
    apiRequest(`/expenses?user_id=${user.user_id}&month=${selectedMonth}&type=Expense`)
      .then((data) => setMonthExpenses(data.expenses))
      .catch(() => setMonthExpenses([]));
  };

  useEffect(loadMonthExpenses, [user.user_id, selectedMonth]);

  useEffect(() => {
    const prevMonth = shiftMonthStr(selectedMonth, -1);

    apiRequest(`/expenses?user_id=${user.user_id}&month=${prevMonth}&type=Expense`)
      .then((data) => setPrevMonthExpenses(data.expenses))
      .catch(() => setPrevMonthExpenses([]));
  }, [user.user_id, selectedMonth]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- keeps the dropdown in sync with the month being viewed
    setDonutRange("this");
  }, [selectedMonth]);

  const reloadAfterChange = () => {
    loadExpenses();
    loadSavingsGoals();
    loadMonthExpenses();
  };

  const handleDelete = async () => {
    if (!deletingExpense) return;

    setError("");
    setDeleting(true);

    try {
      await apiRequest(`/expenses/${deletingExpense.expense_id}?user_id=${user.user_id}`, {
        method: "DELETE"
      });

      reloadAfterChange();
      setDeletingExpense(null);
    }

    catch (err) {
      setError(err.message);
    }

    finally {
      setDeleting(false);
    }
  };

  const handleCategoryCreatedInModal = (newCategory) => {
    setCategoriesByType((current) => ({
      ...current,
      [newCategory.type]: [...(current[newCategory.type] || []), newCategory]
    }));
  };

  const categoryMeta = (categoryName) => {
    const list = categoriesByType[activeType] || [];
    const match = list.find((category) => category.name === categoryName);

    return match
      ? { label: displayName(match.name), icon: match.icon || "📦" }
      : { label: categoryName, icon: "📦" };
  };

  const sortedCategories = [...categories].sort((a, b) => {
    if (isCatchAll(a.name)) return 1;
    if (isCatchAll(b.name)) return -1;
    return displayName(a.name).localeCompare(displayName(b.name));
  });

  // The Source column and filter only matter once an expense has been paid from a savings goal;
  // otherwise every expense is from income.
  const hasSavingsFunded = activeType === "Expense" &&
    expenses.some((expense) => Boolean(expense.funded_by_goal_id));

  const filteredExpenses = expenses.filter((expense) => {
    if (activeType === "Expense" && sourceFilter) {
      const isSavings = Boolean(expense.funded_by_goal_id);
      if (sourceFilter === "Savings" && !isSavings) return false;
      if (sourceFilter === "Income" && isSavings) return false;
    }

    if (searchQuery.trim()) {
      const query = searchQuery.trim().toLowerCase();
      const meta = categoryMeta(expense.category);
      const matches =
        (expense.description || "").toLowerCase().includes(query) ||
        meta.label.toLowerCase().includes(query);
      if (!matches) return false;
    }

    return true;
  });

  const sortedExpenses = [...filteredExpenses].sort(SORT_COMPARATORS[sortBy]);
  const totalPages = Math.max(1, Math.ceil(sortedExpenses.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pagedExpenses = sortedExpenses.slice(
    (currentPage - 1) * PAGE_SIZE,
    currentPage * PAGE_SIZE
  );

  // ---- Month-wide insights (always Expense-type, independent of the table's own filters) ----

  const monthIncomeFundedTotal = monthExpenses.reduce(
    (sum, expense) => sum + splitFundingSource(expense).incomeFunded, 0
  );

  const prevMonthIncomeFundedTotal = (prevMonthExpenses || []).reduce(
    (sum, expense) => sum + splitFundingSource(expense).incomeFunded, 0
  );

  const monthCategoryTotals = {};
  monthExpenses.forEach((expense) => {
    const { incomeFunded } = splitFundingSource(expense);
    if (incomeFunded > 0) {
      monthCategoryTotals[expense.category] = (monthCategoryTotals[expense.category] || 0) + incomeFunded;
    }
  });
  const topCategoryEntry = Object.entries(monthCategoryTotals).sort((a, b) => b[1] - a[1])[0] || null;
  const topCategoryShare = topCategoryEntry && monthIncomeFundedTotal > 0
    ? (topCategoryEntry[1] / monthIncomeFundedTotal) * 100
    : 0;

  const savingsFundedExpenses = monthExpenses.filter((expense) => expense.funded_by_goal_id);
  const savingsFundedTotal = savingsFundedExpenses.reduce(
    (sum, expense) => sum + splitFundingSource(expense).savingsFunded, 0
  );
  const savingsFundedCategories = [...new Set(savingsFundedExpenses.map((expense) => expense.category))];
  const savingsFundedSummary = savingsFundedCategories.length === 1
    ? `${savingsFundedExpenses.length} transaction${savingsFundedExpenses.length === 1 ? "" : "s"} · ${displayName(savingsFundedCategories[0])}`
    : savingsFundedCategories.length > 1
      ? `${savingsFundedExpenses.length} transactions across ${savingsFundedCategories.length} categories`
      : "";

  // For the current month, compare with last month up to the same day, so a half-finished month is
  // not compared with a full one.
  const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const [selYear, selMonthNum] = selectedMonth.split("-").map(Number);
  const prevMonthDate = new Date(selYear, selMonthNum - 2, 1);
  const thisMonthName = MONTH_NAMES[selMonthNum - 1];
  const prevMonthName = MONTH_NAMES[prevMonthDate.getMonth()];
  const today = new Date();
  const isCurrentMonth = today.getFullYear() === selYear && today.getMonth() + 1 === selMonthNum;
  const dayOfMonth = today.getDate();
  const prevMonthToDateTotal = (prevMonthExpenses || [])
    .filter((expense) => Number(expense.expense_date.slice(8, 10)) <= dayOfMonth)
    .reduce((sum, expense) => sum + splitFundingSource(expense).incomeFunded, 0);
  const comparePrevTotal = isCurrentMonth ? prevMonthToDateTotal : prevMonthIncomeFundedTotal;

  const trendPercent = prevMonthExpenses !== null && comparePrevTotal > 0
    ? ((monthIncomeFundedTotal - comparePrevTotal) / comparePrevTotal) * 100
    : null;
  const onlyOneCategory = Object.keys(monthCategoryTotals).length === 1;
  const openAddModal = () => setModalState({ mode: "add", type: "Expense" });
  const openEditModal = (expense, type) => setModalState({ mode: "edit", expense: { ...expense, type } });

  const goToSavingsFunded = () => {
    setActiveType("Expense");
    setSourceFilter("Savings");
  };

  const headerTotalLabel = activeType === "Expense" ? "Total Expenses (This Month)" : "Total Income (This Month)";
  const headerTotalValue = activeType === "Expense" ? monthIncomeFundedTotal : total;
  const monthLabel = formatMonthLabel(selectedMonth);

  // Mirrors Dashboard's budgetNudgeKind, but Expenses only needs the "no budget at all" case for
  // the one-time post-expense tip below.
  const hasNoBudgetThisMonth = Boolean(budgetData) && budgetData.total_budget === 0;

  return (
    <div className="expenses-page">
      <div className="dashboard-header">
        <div className="dashboard-header-top">
          <div>
            <h1 className="dashboard-title">Expenses</h1>
            <p className="dashboard-header-sub">Manage and track your expenses.</p>
            <Link
              to={activeType === "Income" ? "/settings#automatic-income" : "/settings#automatic-expenses"}
              className="manage-auto-expenses-link"
            >
              <span className="material-symbols-outlined" aria-hidden="true">event_repeat</span>
              {activeType === "Income" ? "Manage automatic monthly income" : "Manage automatic monthly expenses"}
            </Link>
          </div>
          <div className="dashboard-header-controls">
            <MonthNav month={selectedMonth} onChange={setSelectedMonth} />
            <button type="button" className="predict-button dashboard-header-action-button" onClick={openAddModal}>
              + Add Expense
            </button>
          </div>
        </div>
      </div>
      {expenseBudgetTipMonth === selectedMonth && (
        <div className="budget-nudge-card budget-nudge-card-compact">
          <span className="budget-nudge-icon"><span className="material-symbols-outlined" aria-hidden="true">lightbulb</span></span>
          <div className="budget-nudge-body">
            <p className="budget-nudge-title">You haven't set a budget for {monthLabel} yet</p>
            <p className="budget-nudge-text">
              Set one to compare your spending with your planned limits.
            </p>
          </div>
          <div className="budget-nudge-actions">
            <Link
              to="/budgets"
              className="predict-button predict-button--compact"
              onClick={() => setExpenseBudgetTipMonth(null)}
            >
              Set Budget
            </Link>
            <button
              type="button"
              className="predict-button predict-button--compact secondary-button"
              onClick={() => setExpenseBudgetTipMonth(null)}
            >
              Not Now
            </button>
          </div>
        </div>
      )}

      <div className="expenses-layout-row">
        <section className="card">
          <div className="card-header-row">
              <h3>
                <span className="section-icon-badge section-icon-badge-accent">
                  <span className="material-symbols-outlined" aria-hidden="true">receipt_long</span>
                </span>
                Transactions ({sortedExpenses.length})
              </h3>  
            
            <span className="expenses-header-total">{headerTotalLabel}: {formatCurrency2(headerTotalValue)}</span>
          </div>
          <div className="transaction-type-tabs">
            <button
              type="button"
              className={`transaction-type-tab ${activeType === "Expense" ? "transaction-type-tab-active" : ""}`}
              onClick={() => { setActiveType("Expense"); setCategoryFilter(""); setSourceFilter(""); }}
            >
              Expense
            </button>
            <button
              type="button"
              className={`transaction-type-tab ${activeType === "Income" ? "transaction-type-tab-active" : ""}`}
              onClick={() => { setActiveType("Income"); setCategoryFilter(""); setSourceFilter(""); }}
            >
              Income
            </button>
          </div>
          <div className="form-group expenses-search-group">
            <label htmlFor="expenseSearch">Search</label>
            <input
              id="expenseSearch"
              type="text"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder="Search by description or category..."
            />
          </div>
          <div className="filter-row">
            <div className="form-group">
              <label htmlFor="categoryFilter">Category</label>
              <select
                id="categoryFilter"
                value={categoryFilter}
                onChange={(event) => setCategoryFilter(event.target.value)}
                disabled={categoriesLoading}
              >

                <option value="">All Categories</option>
                {sortedCategories.map((category) => (
                  <option key={category.category_id} value={category.name}>
                    {displayName(category.name)}
                  </option>
                ))}
              </select>
            </div>
            {hasSavingsFunded && (
              <div className="form-group">
                <label htmlFor="sourceFilter">Source</label>
                <select
                  id="sourceFilter"
                  value={sourceFilter}
                  onChange={(event) => setSourceFilter(event.target.value)}
                >
                  <option value="">All</option>
                  <option value="Income">Income</option>
                  <option value="Savings">Savings</option>
                </select>
              </div>
            )}

            <div className="form-group">
              <label htmlFor="sortBy">Sort by</label>
              <select
                id="sortBy"
                value={sortBy}
                onChange={(event) => setSortBy(event.target.value)}
              >
                <option value="date_desc">Date (Newest)</option>
                <option value="date_asc">Date (Oldest)</option>
                <option value="amount_desc">Amount (High to Low)</option>
                <option value="amount_asc">Amount (Low to High)</option>
              </select>
            </div>
          </div>
          {error && <p className="form-error">{error}</p>}

          {loading ? (
            <p className="section-description">Loading...</p>
          ) : sortedExpenses.length === 0 ? (
            <p className="section-description">
              No {activeType.toLowerCase()} transactions found for this filter.
            </p>
          ) : (
            <div className="table-scroll-wrap">
            <table className="data-table expenses-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Category</th>
                  <th>Description</th>
                  <th>Amount</th>
                  {hasSavingsFunded && <th>Source</th>}
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {pagedExpenses.map((expense) => {
                  const meta = categoryMeta(expense.category);
                  const isSavings = Boolean(expense.funded_by_goal_id);

                  return (
                    <tr key={expense.expense_id}>
                      <td className="exp-date">{expense.expense_date}</td>
                      <td className="exp-cat">
                        <span className="category-label-with-icon">
                          <CategoryIcon category={expense.category} size={28} />
                          {meta.label}
                        </span>
                      </td>
                      <td className="exp-desc">
                        {expense.description || "—"}
                        {expense.recurring_id && (
                          <Link
                            to={expense.type === "Income" ? "/settings#automatic-income" : "/settings#automatic-expenses"}
                            className="auto-expense-badge"
                            title="Added automatically every month. Click to manage it in Settings."
                          >
                            <span className="material-symbols-outlined" aria-hidden="true">event_repeat</span>
                            Auto
                          </Link>
                        )}
                      </td>
                      <td className="exp-amount">{formatCurrency2(expense.amount)}</td>
                      {hasSavingsFunded && (
                        <td className="exp-source">
                          {isSavings ? (
                            <span className="source-badge source-badge-savings">
                              <span className="material-symbols-outlined" aria-hidden="true">savings</span>
                              Paid from savings
                            </span>
                          ) : (
                            <span className="source-badge">Income</span>
                          )}
                        </td>
                      )}
                      <td className="exp-actions">
                        <div className="table-actions">
                          <button
                            type="button"
                            className="table-icon-button table-icon-button-edit"
                            onClick={() => openEditModal(expense, activeType)}
                            aria-label="Edit"
                          >
                            <svg xmlns="http://www.w3.org/2000/svg" height="16px" viewBox="0 -960 960 960" width="16px" fill="#6B7280"><path d="M200-200h57l391-391-57-57-391 391v57Zm-80 80v-170l528-527q12-11 26.5-17t30.5-6q16 0 31 6t26 18l55 56q12 11 17.5 26t5.5 30q0 16-5.5 30.5T817-647L290-120H120Zm640-584-56-56 56 56Zm-141 85-28-29 57 57-29-28Z"/></svg>
                          </button>
                          <button
                            type="button"
                            className="table-icon-button table-icon-button-delete"
                            onClick={() => setDeletingExpense(expense)}
                            aria-label="Delete"
                          >
                            <svg xmlns="http://www.w3.org/2000/svg" height="16px" viewBox="0 -960 960 960" width="16px" fill="#6B7280"><path d="M280-120q-33 0-56.5-23.5T200-200v-520h-40v-80h200v-40h240v40h200v80h-40v520q0 33-23.5 56.5T680-120H280Zm400-600H280v520h400v-520ZM360-280h80v-360h-80v360Zm160 0h80v-360h-80v360ZM280-720v520-520Z"/></svg>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            </div>
          )}

          {sortedExpenses.length > 0 && (
            <p className="section-description pagination-summary">
              Showing {(currentPage - 1) * PAGE_SIZE + 1} to{" "}
              {Math.min(currentPage * PAGE_SIZE, sortedExpenses.length)} of{" "}
              {sortedExpenses.length} transactions
            </p>
          )}

          {totalPages > 1 && (
            <div className="pagination-row">
              <button
                type="button"
                className="predict-button secondary-button"
                onClick={() => setPage((current) => Math.max(1, current - 1))}
                disabled={currentPage === 1}
              >
                ← Previous
              </button>
              <span className="pagination-status">
                Page {currentPage} of {totalPages}
              </span>
              <button
                type="button"
                className="predict-button secondary-button"
                onClick={() => setPage((current) => Math.min(totalPages, current + 1))}
                disabled={currentPage === totalPages}
              >
                Next →
              </button>
            </div>
          )}
        </section>
        <div className="expenses-side-col">
          <CategoryDonutCard
            title="Spending by Category"
            monthExpenses={monthExpenses}
            prevMonthExpenses={prevMonthExpenses}
            prevMonthLoading={prevMonthExpenses === null}
            donutRange={donutRange}
            onDonutRangeChange={setDonutRange}
            decimals={2}
          />
          <button
            type="button"
            className="card savings-funded-compact-card"
            onClick={goToSavingsFunded}
            disabled={savingsFundedExpenses.length === 0}
          >

            <div className="card-header-row">
                <h3>
                  <span className="section-icon-badge section-icon-badge-warning">
                    <span className="material-symbols-outlined" aria-hidden="true">savings</span>
                  </span>
                  Spending from Savings
                  <span className="savings-funded-info-icon" title="Spending covered by money already saved, not this month's income">
                    <span className="material-symbols-outlined" aria-hidden="true">info</span>
                  </span>
                </h3>
              {savingsFundedExpenses.length > 0 && <span className="savings-funded-compact-chevron">›</span>}
            </div>
            {savingsFundedExpenses.length === 0 ? (
              <p className="section-description">Nothing was paid from your savings goals this month.</p>
            ) : (
              <>
                <p className="savings-funded-compact-value">{formatCurrency2(savingsFundedTotal)}</p>
                <p className="savings-funded-compact-caption">{savingsFundedSummary}</p>
              </>
            )}
          </button>
          <div className="card">
            <h3>
              <span className="section-icon-badge section-icon-badge-accent">
                <span className="material-symbols-outlined" aria-hidden="true">lightbulb</span>
              </span>
              Expense Insights
            </h3>
            {monthExpenses.length === 0 ? (
              <p className="section-description">Add some expenses to see insights for this month.</p>
            ) : (
              <ul className="expense-insights-list">
                {topCategoryEntry && (onlyOneCategory ? (
                  <li className="expense-insight-row expense-insight-info">
                    <span className="expense-insight-icon"><span className="material-symbols-outlined" aria-hidden="true">category</span></span>
                    <p>
                      All your spending in {thisMonthName}{isCurrentMonth ? " so far" : ""} is on{" "}
                      {displayName(topCategoryEntry[0])} ({formatCurrency2(topCategoryEntry[1])}).
                    </p>
                  </li>
                ) : (
                  <li className={`expense-insight-row ${topCategoryShare >= 50 ? "expense-insight-warning" : "expense-insight-info"}`}>
                    <span className="expense-insight-icon"><span className="material-symbols-outlined" aria-hidden="true">{topCategoryShare >= 50 ? "warning" : "category"}</span></span>
                    <p>
                      {displayName(topCategoryEntry[0])} is your biggest spending in {thisMonthName}:{" "}
                      {formatCurrency2(topCategoryEntry[1])}, which is {topCategoryShare.toFixed(1)}% of your{" "}
                      {formatCurrency2(monthIncomeFundedTotal)} total.
                    </p>
                  </li>
                ))}

                {savingsFundedExpenses.length > 0 && (
                  <li className="expense-insight-row expense-insight-success">
                    <span className="expense-insight-icon"><span className="material-symbols-outlined" aria-hidden="true">check_circle</span></span>
                    <p>
                      You have {savingsFundedExpenses.length} transaction{savingsFundedExpenses.length === 1 ? "" : "s"}{" "}
                      funded from your savings ({formatCurrency2(savingsFundedTotal)}).
                    </p>
                  </li>
                )}

                {trendPercent !== null && (
                  <li className="expense-insight-row expense-insight-info">
                    <span className="expense-insight-icon"><span className="material-symbols-outlined" aria-hidden="true">info</span></span>
                    <p>
                      {isCurrentMonth
                        ? <>You have spent {formatCurrency2(monthIncomeFundedTotal)} by {dayOfMonth} {thisMonthName}.
                            {" "}By {dayOfMonth} {prevMonthName} you had spent {formatCurrency2(comparePrevTotal)},
                            {" "}so you are spending {Math.abs(trendPercent).toFixed(1)}% {trendPercent >= 0 ? "more" : "less"} than last month so far.</>
                        : <>You spent {formatCurrency2(monthIncomeFundedTotal)} in {thisMonthName}, which is{" "}
                            {Math.abs(trendPercent).toFixed(1)}% {trendPercent >= 0 ? "more" : "less"} than the{" "}
                            {formatCurrency2(comparePrevTotal)} you spent in {prevMonthName}.</>}
                      {trendPercent >= 10 && " Consider reviewing your discretionary spending."}
                    </p>
                  </li>
                )}
              </ul>
            )}
          </div>
        </div>
      </div>
      {modalState && (
        <AddExpenseModal
          userId={user.user_id}
          initialType={modalState.type || "Expense"}
          editingExpense={modalState.mode === "edit" ? modalState.expense : null}
          savingsGoals={savingsGoals}
          onClose={() => setModalState(null)}
          onSaved={(info) => {
            reloadAfterChange();
            setModalState(null);

            if (
              info &&
              info.type === "Expense" &&
              !info.isEditing &&
              info.month === selectedMonth &&
              hasNoBudgetThisMonth &&
              !expenseBudgetTipShown[selectedMonth]
            ) {
              setExpenseBudgetTipMonth(selectedMonth);
              markExpenseBudgetTipShown(selectedMonth);
            }
          }}
          onCategoryCreated={handleCategoryCreatedInModal}
        />
      )}

      {deletingExpense && (
        <DeleteConfirmModal
          title="Delete Expense?"
          icon="delete"
          message="Are you sure you want to delete this expense? This action cannot be undone."
          details={
            <>
              <p className="delete-confirm-details-category">
                {categoryMeta(deletingExpense.category).label}
              </p>
              <p className="delete-confirm-details-date">
                {new Date(`${deletingExpense.expense_date}T00:00:00`).toLocaleDateString(undefined, {
                  day: "numeric", month: "long", year: "numeric"
                })}
              </p>
              <p className="delete-confirm-details-amount">
                {formatCurrency2(deletingExpense.amount)}
                {deletingExpense.funded_by_goal_id && (
                  <span className="source-badge source-badge-savings"><span className="material-symbols-outlined source-badge-icon" aria-hidden="true">savings</span>Paid from Savings</span>
                )}
              </p>
            </>
          }
          onClose={() => setDeletingExpense(null)}
          onConfirm={handleDelete}
          deleting={deleting}
        />
      )}
    </div>
  );
}

export default Expenses;
