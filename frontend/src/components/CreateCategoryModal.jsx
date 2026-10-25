import { useState } from "react";

import { apiRequest } from "../api";


const ICON_CHOICES = [
  "📦", "🏠", "🛒", "🚗", "💡", "🎮", "🍜", "🏥", "🎓",
  "💼", "🏢", "🎁", "💵", "🏦", "👶", "🛡️", "✈️", "🐾",
  "🏋️", "💅", "📚", "❤️", "🎉", "🛠️", "📱", "🎵"
];


function CreateCategoryModal({ userId, type, onClose, onCreated }) {

  const [name, setName] = useState("");
  const [icon, setIcon] = useState(ICON_CHOICES[0]);
  const [spendingType, setSpendingType] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const handleCreate = async (event) => {

    event.preventDefault();

    const trimmedName = name.trim();

    if (!trimmedName) {
      setError("Category name is required.");
      return;
    }

    if (type === "Expense" && !spendingType) {
      setError("Please select a spending type. Choose Essential or Discretionary before creating the category.");
      return;
    }

    setSaving(true);
    setError("");

    try {

      const data = await apiRequest("/categories", {
        method: "POST",
        body: JSON.stringify({
          user_id: userId,
          type,
          name: trimmedName,
          icon,
          spending_type: type === "Expense" ? spendingType : null
        })
      });

      onCreated({
        category_id: data.category_id,
        type,
        name: trimmedName,
        icon,
        ml_mapping: null,
        is_default: 0,
        spending_type: type === "Expense" ? spendingType : null
      });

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

      <div className="modal-card" onClick={(event) => event.stopPropagation()}>

        <h3>Create {type} Category</h3>

        <form onSubmit={handleCreate}>

          <div className="form-group">

            <label htmlFor="categoryName">Category Name</label>

            <input
              id="categoryName"
              type="text"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="e.g. Pet Food"
              autoFocus
            />

          </div>

          <div className="form-group">

            <label>Icon</label>

            <div className="icon-picker-grid">

              {ICON_CHOICES.map((choice) => (

                <button
                  key={choice}
                  type="button"
                  className={`icon-picker-option ${icon === choice ? "icon-picker-option-selected" : ""}`}
                  onClick={() => setIcon(choice)}
                  aria-label={`Choose icon ${choice}`}
                >
                  {choice}
                </button>

              ))}

            </div>

          </div>

          {type === "Expense" && (

            <div className="form-group">

              <label>Spending Type</label>

              <div className="spending-type-toggle">

                <label
                  className={`spending-type-option ${spendingType === "Essential" ? "spending-type-option-selected" : ""}`}
                >
                  <input
                    type="radio"
                    name="category_spending_type"
                    value="Essential"
                    checked={spendingType === "Essential"}
                    onChange={() => setSpendingType("Essential")}
                  />
                  <span className="spending-type-option-title">Essential</span>
                </label>

                <label
                  className={`spending-type-option ${spendingType === "Discretionary" ? "spending-type-option-selected" : ""}`}
                >
                  <input
                    type="radio"
                    name="category_spending_type"
                    value="Discretionary"
                    checked={spendingType === "Discretionary"}
                    onChange={() => setSpendingType("Discretionary")}
                  />
                  <span className="spending-type-option-title">Discretionary</span>
                </label>

              </div>

              <p className="form-hint">
                Every expense in this category will automatically be tagged this way -
                you can change it later in Settings.
              </p>

              <div className="budget-modal-tip">
                💡 Not sure? Choose Essential if the expense is generally
                necessary for your regular needs. Choose Discretionary if
                it's optional or lifestyle-related.
              </div>

            </div>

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

            <button
              type="submit"
              className="predict-button"
              disabled={saving}
            >
              {saving ? "Creating..." : "Create"}
            </button>

          </div>

        </form>

      </div>

    </div>

  );

}

export default CreateCategoryModal;
