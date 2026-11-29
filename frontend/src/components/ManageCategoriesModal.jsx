import { useState } from "react";

import { apiRequest } from "../api";
import CategoryIcon from "./CategoryIcon";
import CreateCategoryModal from "./CreateCategoryModal";
import DeleteConfirmModal from "./DeleteConfirmModal";
import { showToast } from "./toastEvents";
import { categoryLabel } from "./categorySymbols";

const displayName = categoryLabel;

const isCatchAll = (name) => name === "Others" || name === "Other";

// Manage Categories on the Budgets page: create a new expense category or delete one the user
// created, without going to Settings. Built-in categories cannot be deleted.
function ManageCategoriesModal({ userId, categories, onClose, onChanged }) {
  const [showCreate, setShowCreate] = useState(false);
  const [categoryToDelete, setCategoryToDelete] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState("");

  // The user's own categories first (the ones that can be deleted), then the built-in ones
  const sortedCategories = [...categories].sort((a, b) => {
    if (Boolean(a.is_default) !== Boolean(b.is_default)) return a.is_default ? 1 : -1;
    if (isCatchAll(a.name)) return 1;
    if (isCatchAll(b.name)) return -1;
    return displayName(a.name).localeCompare(displayName(b.name));
  });

  const handleCreated = (newCategory) => {
    setShowCreate(false);
    onChanged();
    showToast({
      tone: "success",
      text: `${displayName(newCategory.name)} was added. Click Edit Budgets to set a budget for it.`
    });
  };

  const handleDelete = async () => {
    const category = categoryToDelete;
    setDeleting(true);
    setError("");

    try {
      await apiRequest(`/categories/${category.category_id}?user_id=${userId}`, {
        method: "DELETE"
      });

      setCategoryToDelete(null);
      onChanged();
      showToast({
        tone: "success",
        text: `${displayName(category.name)} was deleted. Its transactions are now under Others.`
      });
    }

    catch (err) {
      setError(err.message);
      setCategoryToDelete(null);
    }

    finally {
      setDeleting(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-card" onClick={(event) => event.stopPropagation()}>
        <h3>
          <span className="section-icon-badge section-icon-badge-accent">
            <span className="material-symbols-outlined" aria-hidden="true">category</span>
          </span>
          Manage Categories
        </h3>
        <p className="section-description">
          Add a category to budget for, or delete one you created and no longer need. Built-in
          categories cannot be deleted.
        </p>

        <button
          type="button"
          className="create-category-button"
          onClick={() => setShowCreate(true)}
        >
          <span className="material-symbols-outlined" aria-hidden="true">add</span>
          Create Category
        </button>

        {error && <p className="form-error">{error}</p>}

        <ul className="manage-categories-list">
          {sortedCategories.map((category) => (
            <li key={category.category_id} className="manage-categories-row">
              <CategoryIcon category={category.name} size={30} />
              <span className="manage-categories-name">{displayName(category.name)}</span>
              {category.is_default ? (
                <span className="manage-categories-builtin">Built-in</span>
              ) : (
                <button
                  type="button"
                  className="table-icon-button table-icon-button-delete manage-categories-delete"
                  onClick={() => setCategoryToDelete(category)}
                  aria-label={`Delete ${displayName(category.name)}`}
                  title="Delete this category"
                >
                  <span className="material-symbols-outlined" aria-hidden="true">delete</span>
                </button>
              )}
            </li>
          ))}
        </ul>

        <div className="modal-actions">
          <button type="button" className="predict-button secondary-button" onClick={onClose}>
            Done
          </button>
        </div>

        {showCreate && (
          <CreateCategoryModal
            userId={userId}
            type="Expense"
            onClose={() => setShowCreate(false)}
            onCreated={handleCreated}
          />
        )}

        {categoryToDelete && (
          <DeleteConfirmModal
            title="Delete Category"
            icon="delete"
            message={`Delete "${displayName(categoryToDelete.name)}"? Its transactions and monthly bills will move to Others, and its budgets will be removed.`}
            confirmLabel="Delete Category"
            deleting={deleting}
            onClose={() => setCategoryToDelete(null)}
            onConfirm={handleDelete}
          />
        )}
      </div>
    </div>
  );
}

export default ManageCategoriesModal;
