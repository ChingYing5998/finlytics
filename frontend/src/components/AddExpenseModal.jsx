import { useEffect, useState } from "react";
import { Link } from "react-router-dom";

import { apiRequest } from "../api";
import CurrencyField from "./CurrencyField";
import CreateCategoryModal from "./CreateCategoryModal";
import CategoryIcon from "./CategoryIcon";
import { showToast } from "./toastEvents";
import { categoryHint, categoryLabel } from "./categorySymbols";
import CalendarField from "./CalendarField";

// Date/toISOString converts to UTC, which silently shifts the calendar date by a day in any
// timezone ahead or behind UTC.
const today = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
};

const formatCurrency = (amount) =>
  `RM${Number(amount).toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  })}`;

const displayName = categoryLabel;

const isCatchAll = (name) => name === "Others" || name === "Other";

// Add/Edit form for a single Expense or Income entry, as a modal so it can be triggered from the
// page header, a transaction row's edit icon, or the Calendar View's day panel - all three just
// pass in different initialType/initialDate/editingExpense combinations.
function AddExpenseModal({
  userId,
  initialType = "Expense",
  initialDate,
  editingExpense = null,
  savingsGoals,
  onClose,
  onSaved,
  onCategoryCreated
}) {
  const isEditing = Boolean(editingExpense);
  const [activeType, setActiveType] = useState(editingExpense?.type || initialType);
  const [categories, setCategories] = useState([]);
  const [categoriesLoading, setCategoriesLoading] = useState(true);
  const [showCreateCategory, setShowCreateCategory] = useState(false);

  const [formData, setFormData] = useState({
    expense_date: editingExpense?.expense_date || initialDate || today(),
    category: editingExpense?.category || "",
    amount: editingExpense ? Number(editingExpense.amount).toFixed(2) : "",
    description: editingExpense?.description || ""
  });

  const [fundingGoalId, setFundingGoalId] = useState(
    editingExpense?.funded_by_goal_id ? String(editingExpense.funded_by_goal_id) : ""
  );
  const [showMismatchConfirm, setShowMismatchConfirm] = useState(false);
  const [repeatMonthly, setRepeatMonthly] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const loadCategories = (type) => {
    setCategoriesLoading(true);

    return apiRequest(`/categories?user_id=${userId}&type=${type}`)
      .then((data) => {
        setCategories(data.categories);
        return data.categories;
      })
      .finally(() => setCategoriesLoading(false));
  };

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- standard fetch-on-mount/tab-change pattern
    loadCategories(activeType).then((loadedCategories) => {
      if (!isEditing) {
        // Keep the chosen category only if it belongs to this tab;
        // switching Expense -> Income must not keep "Rent"
        setFormData((current) => ({
          ...current,
          category: loadedCategories.some((item) => item.name === current.category)
            ? current.category
            : loadedCategories[0]?.name || ""
        }));
      }
    });

    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs whenever the active tab changes
  }, [activeType, userId]);

  const handleFormChange = (event) => {
    const { name, value } = event.target;
    setFormData({ ...formData, [name]: value });

    if (name === "category") {
      setShowMismatchConfirm(false);
    }
  };

  // Only a Completed goal's money can fund an expense - an Active/Paused goal's savings are still
  // earmarked for its own target, not spendable yet.
  const availableGoals = activeType === "Expense"
    ? (savingsGoals || []).filter(
        (goal) =>
          (goal.status === "Completed" && goal.saved_amount > 0) ||
          String(goal.goal_id) === fundingGoalId
      )
    : [];

  const hasLockedGoals = activeType === "Expense" && (savingsGoals || []).some(
    (goal) => goal.status !== "Completed" && goal.saved_amount > 0
  );

  const selectedGoal = availableGoals.find(
    (goal) => String(goal.goal_id) === fundingGoalId
  ) || null;

  const fundingAmount = Number(formData.amount) || 0;

  const plannedFundedAmount = selectedGoal
    ? Math.min(fundingAmount, selectedGoal.saved_amount)
    : 0;

  const fundingShortfall = selectedGoal
    ? Math.max(fundingAmount - selectedGoal.saved_amount, 0)
    : 0;

  // A goal can optionally be linked to the category it was meant to cover (e.g. a "China Trip"
  // goal linked to Travel).
  const goalCategoryMismatch = Boolean(
    selectedGoal?.linked_category && selectedGoal.linked_category !== formData.category
  );

  // "Repeat every month": only for a new Expense not paid from savings. The bill repeats on the
  // same day as the expense date (29-31 become 28, so it works in every month).
  const canRepeat = !isEditing && !selectedGoal;
  const repeatNoun = activeType === "Income" ? "income" : "expense";
  const repeatDay = Math.min(Number(formData.expense_date.slice(8, 10)) || 1, 28);

  const submitExpense = async () => {
    setError("");

    const payload = {
      user_id: userId,
      type: activeType,
      expense_date: formData.expense_date,
      category: formData.category,
      description: formData.description,
      amount: Number(formData.amount),
      funded_by_goal_id: selectedGoal ? selectedGoal.goal_id : null,
      repeat_monthly: canRepeat && repeatMonthly
    };

    setSaving(true);

    try {
      if (isEditing) {
        await apiRequest(`/expenses/${editingExpense.expense_id}`, {
          method: "PUT",
          body: JSON.stringify(payload)
        });
      }

      else {
        const result = await apiRequest("/expenses", {
          method: "POST",
          body: JSON.stringify(payload)
        });

        if (result.recurring_id) {
          showToast({
            tone: "success",
            text: `This ${repeatNoun} will be added automatically on day ${result.day_of_month} of every month. You can change or stop it in Settings.`
          });
        }
      }

      onSaved({
        type: activeType,
        month: formData.expense_date.slice(0, 7),
        isEditing
      });

      if (activeType === "Expense") {
        warnIfOverBudget(formData.category, formData.expense_date.slice(0, 7));
      }
    }

    catch (err) {
      setError(err.message);
    }

    finally {
      setSaving(false);
    }
  };

  // Overspending alert: after an expense is saved, check that category's budget for the month and
  // pop up a warning at 80% used or over the limit.
  const warnIfOverBudget = (category, month) => {
    apiRequest(`/budgets?user_id=${userId}&month=${month}`)
      .then((data) => {
        const row = (data.categories || []).find((item) => item.category === category);

        if (!row || !(row.budget_amount > 0)) return;

        const used = row.actual_amount / row.budget_amount;
        const label = displayName(category);

        if (used > 1) {
          showToast({
            tone: "danger",
            text: `Heads up! You're ${formatCurrency(row.actual_amount - row.budget_amount)} over your ${label} budget this month.`
          });
        }

        else if (used >= 0.8) {
          showToast({
            tone: "warning",
            text: `Heads up! You've used ${(used * 100).toFixed(1)}% of your ${label} budget this month.`
          });
        }
      })
      .catch(() => {});
  };

  const handleSubmit = (event) => {
    event.preventDefault();

    if (goalCategoryMismatch && !showMismatchConfirm) {
      setShowMismatchConfirm(true);
      return;
    }

    submitExpense();
  };

  const handleCategoryCreated = (newCategory) => {
    setCategories((current) => [...current, newCategory]);
    setFormData((current) => ({ ...current, category: newCategory.name }));
    setShowCreateCategory(false);
    onCategoryCreated?.(newCategory);
  };

  const sortedCategories = [...categories].sort((a, b) => {
    if (isCatchAll(a.name)) return 1;
    if (isCatchAll(b.name)) return -1;
    return displayName(a.name).localeCompare(displayName(b.name));
  });

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-card modal-card-wide" onClick={(event) => event.stopPropagation()}>
        <h3>
          <span className="section-icon-badge section-icon-badge-accent">
            <span className="material-symbols-outlined" aria-hidden="true">
              {activeType === "Income" ? "payments" : "receipt_long"}
            </span>
          </span>
          {isEditing ? `Edit ${activeType}` : `Add ${activeType}`}
        </h3>
        {!isEditing && (
          <div className="transaction-type-tabs">
            <button
              type="button"
              className={`transaction-type-tab ${activeType === "Expense" ? "transaction-type-tab-active" : ""}`}
              onClick={() => setActiveType("Expense")}
            >
              Expense
            </button>
            <button
              type="button"
              className={`transaction-type-tab ${activeType === "Income" ? "transaction-type-tab-active" : ""}`}
              onClick={() => setActiveType("Income")}
            >
              Income
            </button>
          </div>
        )}

        <form onSubmit={handleSubmit}>
          <div className="form-group">
            <label htmlFor="modal_expense_date">Date</label>
            <CalendarField
              id="modal_expense_date"
              type="date"
              name="expense_date"
              value={formData.expense_date}
              onChange={handleFormChange}
              required
            />
          </div>
          <div className="form-group">
            <label htmlFor="modal_category">Category</label>

            {/* The browser's dropdown list itself can only show text, so the chosen category's
               icon sits inside the closed box. */}
            <div className="select-with-icon">
            {formData.category && <CategoryIcon category={formData.category} size={26} />}

            <select
              id="modal_category"
              name="category"
              value={formData.category}
              onChange={handleFormChange}
              disabled={categoriesLoading}
            >

              {sortedCategories.map((category) => (
                <option key={category.category_id} value={category.name}>
                  {displayName(category.name)}
                </option>
              ))}
            </select>
            </div>
            {formData.category && (
              <p className="form-hint">
                {activeType === "Income" ? "Counted as income for this month." : categoryHint(formData.category)}
              </p>
            )}
          </div>
          <button
            type="button"
            className="create-category-button"
            onClick={() => setShowCreateCategory(true)}
          >
            <span className="material-symbols-outlined" aria-hidden="true">add</span>
            Create Category
          </button>
          <p className="category-manage-hint">
            To rename or delete a category, go to{" "}
            <Link to="/settings#categories" onClick={onClose}>Settings → Categories</Link>.
          </p>
          <CurrencyField
            id="modal_amount"
            name="amount"
            label="Amount"
            value={formData.amount}
            onChange={handleFormChange}
            required
          />
          {availableGoals.length === 1 && (
            <label className="paid-from-savings-toggle">
              <input
                type="checkbox"
                checked={Boolean(selectedGoal)}
                onChange={(event) => {
                  setFundingGoalId(event.target.checked ? String(availableGoals[0].goal_id) : "");
                  setShowMismatchConfirm(false);
                }}
              />
              <span>
                Use my {availableGoals[0].name} savings{" "}
                for this expense ({formatCurrency(availableGoals[0].saved_amount)} available)
              </span>
            </label>
          )}

          {availableGoals.length > 1 && (
            <div className="paid-from-savings-toggle paid-from-savings-picker">
              <div className="form-group">
                <label htmlFor="modal_fundingGoal">Use Savings Goal for this expense</label>
                <select
                  id="modal_fundingGoal"
                  value={fundingGoalId}
                  onChange={(event) => {
                    setFundingGoalId(event.target.value);
                    setShowMismatchConfirm(false);
                  }}
                >
                  <option value="">Don't pay from savings</option>
                  {availableGoals.map((goal) => (
                    <option key={goal.goal_id} value={goal.goal_id}>
                      {goal.name} - {formatCurrency(goal.saved_amount)} available
                    </option>
                  ))}
                </select>
              </div>
              <span>
                Use money you saved earlier for this expense. It will
                not be deducted from your current monthly income.
              </span>
            </div>
          )}

          {activeType === "Expense" && hasLockedGoals && !selectedGoal && (
            <p className="form-hint form-hint-with-icon">
              <span className="material-symbols-outlined" aria-hidden="true">info</span>
              <span>
                Your savings goals are still in progress, so their money can&apos;t pay for
                expenses yet. Once a goal is completed, you can use its savings here.
              </span>
            </p>
          )}

          {selectedGoal && fundingAmount > 0 && (
            <div className="funding-goal-breakdown">
              <div className="funding-goal-breakdown-row">
                <span>{selectedGoal.name} savings</span>
                <span>{formatCurrency(selectedGoal.saved_amount)}</span>
              </div>
              <div className="funding-goal-breakdown-row">
                <span>Used from savings</span>
                <span>-{formatCurrency(plannedFundedAmount)}</span>
              </div>
              <div className="funding-goal-breakdown-row funding-goal-breakdown-total">
                <span>Remaining goal money</span>
                <span>{formatCurrency(selectedGoal.saved_amount - plannedFundedAmount)}</span>
              </div>
              {fundingShortfall > 0 && (
                <p className="funding-goal-split-note">
                  <span className="material-symbols-outlined inline-icon inline-icon-inherit" aria-hidden="true">warning</span>{" "}{selectedGoal.name} only has {formatCurrency(selectedGoal.saved_amount)}{" "}
                  saved. The remaining {formatCurrency(fundingShortfall)} will come from
                  your current income.
                </p>
              )}
            </div>
          )}

          {goalCategoryMismatch && showMismatchConfirm && (
            <div className="goal-mismatch-warning">
              <p className="goal-mismatch-warning-title">
                <span className="material-symbols-outlined inline-icon inline-icon-inherit" aria-hidden="true">warning</span> Different from goal purpose
              </p>
              <p className="goal-mismatch-warning-text">
                This expense is categorised as <strong>{displayName(formData.category)}</strong>,
                while {selectedGoal.name} was created for{" "}
                <strong>{displayName(selectedGoal.linked_category)}</strong>. Continuing will
                reduce the available balance from {formatCurrency(selectedGoal.saved_amount)} to{" "}
                {formatCurrency(Math.max(selectedGoal.saved_amount - plannedFundedAmount, 0))}.
              </p>
              <div className="goal-mismatch-warning-actions">
                <button
                  type="button"
                  className="predict-button secondary-button"
                  onClick={() => setShowMismatchConfirm(false)}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="predict-button"
                  disabled={saving}
                  onClick={() => {
                    setShowMismatchConfirm(false);
                    submitExpense();
                  }}
                >
                  {saving ? "Saving..." : "Continue"}
                </button>
              </div>
            </div>
          )}

          <div className="form-group">
            <label htmlFor="modal_description">Description</label>
            <input
              id="modal_description"
              type="text"
              name="description"
              value={formData.description}
              onChange={handleFormChange}
              placeholder="Optional note"
            />
          </div>
          {canRepeat && (
            <>
              <label className="paid-from-savings-toggle repeat-monthly-toggle">
                <input
                  type="checkbox"
                  checked={repeatMonthly}
                  onChange={(event) => setRepeatMonthly(event.target.checked)}
                />
                <span>
                  <strong>Repeat every month</strong>{" "}
                  {activeType === "Income" ? "(e.g. salary or a part-time job)" : "(e.g. rent, phone bill or insurance)"}
                </span>
              </label>
              {repeatMonthly && (
                <p className="form-hint form-hint-with-icon">
                  <span className="material-symbols-outlined" aria-hidden="true">event_repeat</span>
                  <span>
                    This {repeatNoun} will be added automatically on day {repeatDay} of every month.
                    You can change or stop it in Settings, under Automatic Monthly{" "}
                    {activeType === "Income" ? "Income" : "Expenses"}.
                  </span>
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
              {saving ? "Saving..." : isEditing ? "Save Changes" : `+ Add ${activeType}`}
            </button>
          </div>
        </form>
        {showCreateCategory && (
          <CreateCategoryModal
            userId={userId}
            type={activeType}
            onClose={() => setShowCreateCategory(false)}
            onCreated={handleCategoryCreated}
          />
        )}
      </div>
    </div>
  );
}

export default AddExpenseModal;
