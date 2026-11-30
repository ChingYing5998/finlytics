import { useState } from "react";

import { apiRequest } from "../api";
import CurrencyField from "./CurrencyField";
import { formatMonthLabel } from "../pages/aiAnalysisShared";
import CategoryIcon from "./CategoryIcon";
import CreateCategoryModal from "./CreateCategoryModal";
import DeleteConfirmModal from "./DeleteConfirmModal";
import { showToast } from "./toastEvents";

const STEP = 50;

const formatCurrency = (amount) =>
  `RM${Number(amount).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const displayName = (name) => name.replace(/_/g, " ");

// One modal used everywhere a budget is created or adjusted (header "+ Create Budget", the table's
// "Edit Budgets" link, and Quick Actions' "Create Budget"). New categories can be created here
// (ready for a budget straight away), and categories the user created can be deleted.
function CreateEditBudgetModal({
  userId,
  month,
  categories,
  currentValues,
  recommendedAmounts,
  recommendedRanges = {},
  recommendedBasis = {},
  recommendationIncome = 0,
  recommendationIncomeMonth = null,
  onClose,
  onSaved,
  onCategoriesChanged
}) {
  const [formValues, setFormValues] = useState(currentValues);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [showCreateCategory, setShowCreateCategory] = useState(false);
  const [categoryToDelete, setCategoryToDelete] = useState(null);
  const [deletingCategory, setDeletingCategory] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState(null);

  // A new category is added to the list and its amount box is focused, ready for a budget
  const handleCategoryCreated = async (newCategory) => {
    setShowCreateCategory(false);
    await onCategoriesChanged();
    setNewCategoryName(newCategory.name);

    setTimeout(() => {
      const input = document.getElementById(`budget-${newCategory.name}`);
      input?.scrollIntoView({ behavior: "smooth", block: "center" });
      input?.focus();
    }, 50);
  };

  const handleDeleteCategory = async () => {
    const category = categoryToDelete;
    setDeletingCategory(true);
    setError("");

    try {
      await apiRequest(`/categories/${category.category_id}?user_id=${userId}`, {
        method: "DELETE"
      });

      setFormValues((current) => {
        const next = { ...current };
        delete next[category.name];
        return next;
      });
      await onCategoriesChanged();
      showToast({
        tone: "success",
        text: `${displayName(category.name)} was deleted. Its transactions are now under Others.`
      });
    }

    catch (err) {
      setError(err.message);
    }

    finally {
      setDeletingCategory(false);
      setCategoryToDelete(null);
    }
  };

  const sortedCategories = [...categories].sort((a, b) => {
    if (a.name === "Others" || a.name === "Other") return 1;
    if (b.name === "Others" || b.name === "Other") return -1;
    return displayName(a.name).localeCompare(displayName(b.name));
  });

  const setAmount = (category, value) =>
    setFormValues((current) => ({ ...current, [category]: value }));

  const step = (category, delta) => {
    const current = Number(formValues[category]) || 0;
    const next = Math.max(0, current + delta);
    setAmount(category, next.toFixed(2));
  };

  const totalBudget = Object.values(formValues).reduce(
    (sum, value) => sum + (Number(value) || 0), 0
  );

  // Compared like for like: only the categories the user has set a budget for AND that have a
  // recommendation.
  const recommendedCategories = sortedCategories.filter(
    (category) => (recommendedAmounts[category.name] || 0) > 0
      && (Number(formValues[category.name]) || 0) > 0
  );

  const totalRecommended = recommendedCategories.reduce(
    (sum, category) => sum + recommendedAmounts[category.name], 0
  );

  const totalBudgetForRecommended = recommendedCategories.reduce(
    (sum, category) => sum + (Number(formValues[category.name]) || 0), 0
  );

  // Budgets set for categories with no recommendation (e.g. a category the user created) aren't
  // part of the comparison.
  const hasUncomparedBudget = sortedCategories.some(
    (category) => !((recommendedAmounts[category.name] || 0) > 0)
      && (Number(formValues[category.name]) || 0) > 0
  );
  const uncomparedNote = hasUncomparedBudget
    ? " Categories without a recommended amount are not included."
    : "";

  // Only compared once at least one budget has been entered, so an empty form doesn't warn that
  // RM0 is "less than you usually spend".
  const budgetRatio = totalRecommended > 0 && totalBudgetForRecommended > 0
    ? totalBudgetForRecommended / totalRecommended
    : null;

  const handleSave = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError("");

    try {
      for (const category of categories) {
        const value = formValues[category.name];

        if (value === "" || value === null || value === undefined) continue;

        await apiRequest("/budgets", {
          method: "POST",
          body: JSON.stringify({
            user_id: userId,
            month,
            category: category.name,
            budget_amount: Number(value)
          })
        });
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
      <div className="modal-card modal-card-wide" onClick={(event) => event.stopPropagation()}>
        <h3 className="modal-title">
          <span className="section-icon-badge section-icon-badge-accent">
            <span className="material-symbols-outlined" aria-hidden="true">edit_calendar</span>
          </span>
          Create / Edit Budget
        </h3>
        <p className="section-description">
          Set how much you plan to spend in each category for {formatMonthLabel(month)}.
        </p>
        <div className="budget-modal-tip">
          <span className="material-symbols-outlined" aria-hidden="true">lightbulb</span>
          <span>
            {recommendationIncome > 0 ? (
              <>
                Recommended amounts are based on your income of{" "}
                <strong>{formatCurrency(recommendationIncome)}</strong>
                {recommendationIncomeMonth && recommendationIncomeMonth !== month && (
                  <> (from {formatMonthLabel(recommendationIncomeMonth)}, as this month has no income yet)</>
                )}{" "}
                and what people with a similar income usually spend on each category.
                {Object.keys(recommendedBasis).length > 0 && (
                  <> Fixed costs such as rent use what you paid recently.</>
                )}{" "}
                You can always edit them later.
              </>
            ) : (
              <>Log your income for this month to see recommended amounts for each category.</>
            )}
          </span>
        </div>
        <button
          type="button"
          className="create-category-button"
          onClick={() => setShowCreateCategory(true)}
        >
          <span className="material-symbols-outlined" aria-hidden="true">add</span>
          Create Category
        </button>
        {categories.length === 0 ? (
          <p className="section-description">No expense categories yet.</p>
        ) : (
          <form onSubmit={handleSave}>
            <div className="budget-modal-categories">
              {sortedCategories.map((category) => {
                const recommended = recommendedAmounts[category.name];

                return (
                  <div
                    className={`budget-modal-category-row ${category.name === newCategoryName ? "budget-modal-category-row-new" : ""}`}
                    key={category.name}
                  >

                    <CategoryIcon category={category.name} size={34} />
                    <div className="budget-modal-category-info">
                      <p className="budget-modal-category-name">
                        {displayName(category.name)}
                        {!category.is_default && (
                          <button
                            type="button"
                            className="budget-modal-category-delete"
                            onClick={() => setCategoryToDelete(category)}
                            aria-label={`Delete ${displayName(category.name)} category`}
                            title="Delete this category"
                          >
                            <span className="material-symbols-outlined" aria-hidden="true">delete</span>
                          </button>
                        )}
                      </p>
                      {recommended > 0 && (
                        <p className="budget-modal-category-hint">
                          Recommended: <strong>{formatCurrency(recommended)}</strong>
                          {recommendedBasis[category.name] === "recent" && " (your recent payments)"}
                          {recommendedRanges[category.name] && (
                            <> · Usual: {formatCurrency(recommendedRanges[category.name].low)} to{" "}
                            {formatCurrency(recommendedRanges[category.name].high)}</>
                          )}
                        </p>
                      )}
                    </div>
                    <div className="budget-stepper">
                      <button
                        type="button"
                        className="budget-stepper-btn"
                        onClick={() => step(category.name, -STEP)}
                        aria-label={`Decrease ${displayName(category.name)} budget`}
                      >
                        −
                      </button>
                      <div className="budget-stepper-input">
                        <CurrencyField
                          id={`budget-${category.name}`}
                          value={formValues[category.name] || ""}
                          onChange={(event) => setAmount(category.name, event.target.value)}
                        />
                      </div>
                      <button
                        type="button"
                        className="budget-stepper-btn"
                        onClick={() => step(category.name, STEP)}
                        aria-label={`Increase ${displayName(category.name)} budget`}
                      >
                        +
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="budget-modal-total-row">
              <div>
                <p className="budget-modal-total-label">Total Monthly Budget</p>
                <p className="budget-modal-total-value">{formatCurrency(totalBudget)}</p>
              </div>
              {budgetRatio !== null && (
                <p className={`budget-modal-range-note ${
                  budgetRatio >= 0.8 && budgetRatio <= 1.2
                    ? "budget-modal-range-note-ok"
                    : "budget-modal-range-note-warn"
                }`}>
                  {budgetRatio >= 0.8 && budgetRatio <= 1.2 ? (
                    <><span className="material-symbols-outlined" aria-hidden="true">check_circle</span><span>Your budgets for these categories ({formatCurrency(totalBudgetForRecommended)}) are close to the recommended total ({formatCurrency(totalRecommended)}).{uncomparedNote}</span></>
                  ) : budgetRatio > 1.2 ? (
                    <><span className="material-symbols-outlined" aria-hidden="true">warning</span><span>Your budgets for these categories ({formatCurrency(totalBudgetForRecommended)}) are more than the recommended total ({formatCurrency(totalRecommended)}). That&apos;s fine, but a lower limit would help you save more.{uncomparedNote}</span></>
                  ) : (
                    <><span className="material-symbols-outlined" aria-hidden="true">warning</span><span>Your budgets for these categories ({formatCurrency(totalBudgetForRecommended)}) are less than the recommended total ({formatCurrency(totalRecommended)}), so they may be hard to keep to.{uncomparedNote}</span></>
                  )}
                </p>
              )}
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
                {saving ? "Saving..." : "Save Budget"}
              </button>
            </div>
          </form>
        )}
        {showCreateCategory && (
          <CreateCategoryModal
            userId={userId}
            type="Expense"
            onClose={() => setShowCreateCategory(false)}
            onCreated={handleCategoryCreated}
          />
        )}
        {categoryToDelete && (
          <DeleteConfirmModal
            title="Delete Category"
            icon="delete"
            message={`Delete "${displayName(categoryToDelete.name)}"? Its transactions and monthly bills will move to Others, and its budgets will be removed.`}
            confirmLabel="Delete Category"
            deleting={deletingCategory}
            onClose={() => setCategoryToDelete(null)}
            onConfirm={handleDeleteCategory}
          />
        )}
      </div>
    </div>
  );
}

export default CreateEditBudgetModal;
