import { useState } from "react";

import { apiRequest } from "../api";
import { categoryLabel } from "./categorySymbols";

// Rename a category the user created (Settings). The new name is also used on its past
// transactions, budgets and automatic monthly items.
function RenameCategoryModal({ userId, category, onClose, onRenamed }) {
  const [name, setName] = useState(categoryLabel(category.name));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const handleSave = async (event) => {
    event.preventDefault();

    if (!name.trim()) {
      setError("Category name is required.");
      return;
    }

    setSaving(true);
    setError("");

    try {
      const data = await apiRequest(`/categories/${category.category_id}/name`, {
        method: "PUT",
        body: JSON.stringify({ user_id: userId, name })
      });

      onRenamed(category, data.name);
    }

    catch (err) {
      setError(err.message);
      setSaving(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-card" onClick={(event) => event.stopPropagation()}>
        <h3>
          <span className="section-icon-badge section-icon-badge-accent">
            <span className="material-symbols-outlined" aria-hidden="true">edit</span>
          </span>
          Rename Category
        </h3>
        <form onSubmit={handleSave}>
          <div className="form-group">
            <label htmlFor="renameCategoryName">Category Name</label>
            <input
              id="renameCategoryName"
              type="text"
              value={name}
              onChange={(event) => setName(event.target.value)}
              autoFocus
            />
            <p className="form-hint">
              Past transactions, budgets and automatic monthly items in this category will use the
              new name. Completed analyses are not changed.
            </p>
          </div>

          {error && <p className="form-error">{error}</p>}

          <div className="modal-actions">
            <button type="button" className="predict-button secondary-button" onClick={onClose} disabled={saving}>
              Cancel
            </button>
            <button type="submit" className="predict-button" disabled={saving}>
              {saving ? "Saving..." : "Save Name"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default RenameCategoryModal;
