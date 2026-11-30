import { useEffect, useState } from "react";

import { apiRequest } from "../api";
import CategoryIcon from "./CategoryIcon";
import DeleteConfirmModal from "./DeleteConfirmModal";
import { showToast } from "./toastEvents";
import LoadingSpinner from "./LoadingSpinner";

const displayName = (name) => name.replace(/_/g, " ");

const formatAmount = (value) =>
  Number(value).toLocaleString("en-MY", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const isCatchAll = (name) => name === "Others" || name === "Other";

// Wording for the two kinds of automatic monthly item in Settings.
const TEXT = {
  Expense: {
    title: "Automatic Monthly Expenses",
    icon: "receipt_long",
    description: "For bills you pay every month (e.g. rent, phone or insurance), the system can log them for you as ordinary expenses, which you can still edit or delete. You can also tick \"Repeat every month\" when you add an expense.",
    nameLabel: "Bill name (optional)",
    namePlaceholder: "e.g. Phone bill",
    categoryLabel: "Category",
    dayLabel: "Day paid",
    noun: "expense",
    addButton: "Add Monthly Expense",
    stopTitle: "Stop Monthly Expense?",
    stopButton: "Stop Expense",
    stopHint: "Stop adding this bill"
  },
  Income: {
    title: "Automatic Monthly Income",
    icon: "payments",
    description: "If you get the same income every month (e.g. your salary or a part-time job), the system can log it for you, so you don't need to enter it every month. You can add more than one, and you can also tick \"Repeat every month\" when you add income.",
    nameLabel: "Income name (optional)",
    namePlaceholder: "e.g. Part-time job",
    categoryLabel: "Income source",
    dayLabel: "Day received",
    noun: "income",
    addButton: "Add Monthly Income",
    stopTitle: "Stop Monthly Income?",
    stopButton: "Stop Income",
    stopHint: "Stop adding this income"
  }
};

// One Settings card for automatic monthly bills (type "Expense") or incomes (type "Income"): a
// list with edit and stop buttons, and a form to add or edit one.
function RecurringItemsCard({ userId, type, refreshKey }) {
  const text = TEXT[type];
  const sectionId = type === "Income" ? "automatic-income" : "automatic-expenses";

  const [items, setItems] = useState([]);
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState("");
  const [amount, setAmount] = useState("");
  const [day, setDay] = useState(1);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [editingItem, setEditingItem] = useState(null);
  const [itemToStop, setItemToStop] = useState(null);
  const [stopping, setStopping] = useState(false);

  const loadItems = () =>
    apiRequest(`/recurring-expenses?user_id=${userId}&type=${type}`)
      .then((data) => setItems(data.recurring_expenses));

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- standard fetch-on-mount loading pattern
    setLoading(true);

    Promise.all([
      loadItems(),
      apiRequest(`/categories?user_id=${userId}&type=${type}`).then((data) => setCategories(data.categories))
    ])
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));

    // eslint-disable-next-line react-hooks/exhaustive-deps -- reloads when the user or their categories change
  }, [userId, type, refreshKey]);

  // The Expenses page links here as /settings#automatic-expenses (or #automatic-income)
  useEffect(() => {
    if (!loading && window.location.hash === `#${sectionId}`) {
      document.getElementById(sectionId)?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [loading, sectionId]);

  const sortedCategories = [...categories].sort((a, b) => {
    if (isCatchAll(a.name)) return 1;
    if (isCatchAll(b.name)) return -1;
    return displayName(a.name).localeCompare(displayName(b.name));
  });

  // Income defaults to Salary (the most common), bills to the first category
  const defaultCategory = (type === "Income" && sortedCategories.find((item) => item.name === "Salary"))
    || sortedCategories[0];
  const selectedCategory = category || defaultCategory?.name || "";
  const itemName = (item) => item.description || displayName(item.category);

  const resetForm = () => {
    setEditingItem(null);
    setDescription("");
    setAmount("");
    setDay(1);
    setCategory("");
  };

  const startEdit = (item) => {
    setError("");
    setEditingItem(item);
    setDescription(item.description || "");
    setCategory(item.category);
    setAmount(Number(item.amount).toFixed(2));
    setDay(item.day_of_month);
  };

  // The day decides whether it starts this month or next month (same rule as the backend).
  const startMonth = () => {
    const today = new Date();
    const start = today.getDate() < Number(day)
      ? today
      : new Date(today.getFullYear(), today.getMonth() + 1, 1);
    return start.toLocaleDateString("en-MY", { month: "long", year: "numeric" });
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError("");

    try {
      await apiRequest(editingItem ? `/recurring-expenses/${editingItem.recurring_id}` : "/recurring-expenses", {
        method: editingItem ? "PUT" : "POST",
        body: JSON.stringify({
          user_id: userId,
          type,
          description,
          category: selectedCategory,
          amount: Number(amount) || 0,
          day_of_month: Number(day)
        })
      });

      await loadItems();
      showToast({
        tone: "success",
        text: editingItem
          ? `${description || displayName(selectedCategory)} was updated. The change applies from the next time it is added.`
          : `${description || displayName(selectedCategory)} will be added every month.`
      });
      resetForm();
    }

    catch (err) {
      setError(err.message);
    }

    finally {
      setSaving(false);
    }
  };

  // Runs after the user confirms in the pop-up
  const handleStop = async () => {
    const item = itemToStop;
    setError("");
    setStopping(true);

    try {
      await apiRequest(`/recurring-expenses/${item.recurring_id}?user_id=${userId}`, {
        method: "DELETE"
      });

      setItems((current) => current.filter((row) => row.recurring_id !== item.recurring_id));

      if (editingItem?.recurring_id === item.recurring_id) {
        resetForm();
      }

      showToast({ tone: "success", text: `${itemName(item)} will no longer be added.` });
    }

    catch (err) {
      setError(err.message);
    }

    finally {
      setStopping(false);
      setItemToStop(null);
    }
  };

  return (
    <section className="card" id={sectionId}>
      <h2>
        <span className="section-icon-badge section-icon-badge-accent"><span className="material-symbols-outlined" aria-hidden="true">{text.icon}</span></span>
        {text.title}
      </h2>
      <p className="section-description">{text.description}</p>
      {loading ? (
        <LoadingSpinner />
      ) : (
        <>
          {items.length > 0 && (
            <ul className="recurring-bill-list">
              {items.map((item) => (
                <li
                  key={item.recurring_id}
                  className={`recurring-bill-item ${editingItem?.recurring_id === item.recurring_id ? "recurring-bill-item-editing" : ""}`}
                >
                  <CategoryIcon category={item.category} size={34} />
                  <span className="recurring-bill-text">
                    <strong>{itemName(item)}</strong>
                    <span>{displayName(item.category)} · RM{formatAmount(item.amount)} on day {item.day_of_month}</span>
                  </span>
                  <button
                    type="button"
                    className="table-icon-button table-icon-button-edit"
                    onClick={() => startEdit(item)}
                    aria-label={`Edit ${itemName(item)}`}
                    title="Edit"
                  >
                    <span className="material-symbols-outlined" aria-hidden="true">edit</span>
                  </button>
                  <button
                    type="button"
                    className="table-icon-button table-icon-button-delete"
                    onClick={() => setItemToStop(item)}
                    aria-label={`Stop adding ${itemName(item)}`}
                    title={text.stopHint}
                  >
                    <span className="material-symbols-outlined" aria-hidden="true">delete</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <form onSubmit={handleSubmit}>
            {editingItem && (
              <p className="recurring-bill-editing-note">
                Editing <strong>{itemName(editingItem)}</strong>
              </p>
            )}
            <div className="settings-field-pair">
              <div className="form-group">
                <label htmlFor={`${sectionId}-name`} className="settings-field-label">{text.nameLabel}</label>
                <input
                  id={`${sectionId}-name`}
                  type="text"
                  maxLength={60}
                  placeholder={text.namePlaceholder}
                  value={description}
                  onChange={(event) => setDescription(event.target.value)}
                />
              </div>
              <div className="form-group">
                <label htmlFor={`${sectionId}-category`} className="settings-field-label">{text.categoryLabel}</label>
                <select
                  id={`${sectionId}-category`}
                  value={selectedCategory}
                  onChange={(event) => setCategory(event.target.value)}
                >
                  {sortedCategories.map((option) => (
                    <option key={option.category_id} value={option.name}>
                      {displayName(option.name)}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="settings-field-pair">
              <div className="form-group">
                <label htmlFor={`${sectionId}-amount`} className="settings-field-label">Monthly amount</label>
                <div className="settings-amount-input">
                  <span aria-hidden="true">RM</span>
                  <input
                    id={`${sectionId}-amount`}
                    type="number"
                    min="0.01"
                    step="0.01"
                    placeholder="0.00"
                    value={amount}
                    onChange={(event) => setAmount(event.target.value)}
                    required
                  />
                </div>
              </div>
              <div className="form-group">
                <label htmlFor={`${sectionId}-day`} className="settings-field-label">{text.dayLabel}</label>
                <select
                  id={`${sectionId}-day`}
                  value={day}
                  onChange={(event) => setDay(event.target.value)}
                >
                  {Array.from({ length: 28 }, (_, index) => index + 1).map((option) => (
                    <option key={option} value={option}>Day {option} of the month</option>
                  ))}
                </select>
              </div>
            </div>
            <div className="settings-summary">
              <span className="material-symbols-outlined" aria-hidden="true">event_repeat</span>
              <p>
                {Number(amount) <= 0
                  ? `Enter the monthly amount to see when the ${text.noun} will be added.`
                  : editingItem
                    ? <>From the next time it is added, <strong>RM{formatAmount(amount)}</strong> will be added on <strong>day {day}</strong> of every month.</>
                    : <><strong>RM{formatAmount(amount)}</strong> will be added as {type === "Income" ? "income" : "an expense"} on <strong>day {day}</strong> of every month, starting {startMonth()}.</>}
                {" "}Past months are never changed.
              </p>
            </div>

            {error && <p className="form-error">{error}</p>}

            <div className="recurring-bill-actions">
              {editingItem && (
                <button type="button" className="predict-button secondary-button" onClick={resetForm} disabled={saving}>
                  Cancel
                </button>
              )}
              <button type="submit" className="predict-button" disabled={saving}>
                {saving
                  ? (editingItem ? "Saving..." : "Adding...")
                  : (editingItem ? "Save Changes" : text.addButton)}
              </button>
            </div>
          </form>
        </>
      )}
      {itemToStop && (
        <DeleteConfirmModal
          title={text.stopTitle}
          icon="delete"
          message={`Stop adding "${itemName(itemToStop)}" every month? Transactions it already added stay in your records, and you can still edit or delete them on the Expenses page.`}
          details={
            <>
              <p className="delete-confirm-details-category">{itemName(itemToStop)}</p>
              <p className="delete-confirm-details-amount">
                RM{formatAmount(itemToStop.amount)} on day {itemToStop.day_of_month} of every month
              </p>
            </>
          }
          confirmLabel={text.stopButton}
          deleting={stopping}
          onClose={() => setItemToStop(null)}
          onConfirm={handleStop}
        />
      )}
    </section>
  );
}

export default RecurringItemsCard;
