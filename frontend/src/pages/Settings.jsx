import { useEffect, useState } from "react";

import { apiRequest } from "../api";
import { showToast } from "../components/toastEvents";
import { useAuth } from "../context/useAuth";
import ChangePasswordModal from "../components/ChangePasswordModal";
import CategoryIcon from "../components/CategoryIcon";
import DeleteConfirmModal from "../components/DeleteConfirmModal";
import "../App.css";

const REMINDER_FREQUENCIES = [
  { value: "daily", label: "Daily" },
  { value: "every_3_days", label: "Every 3 days" },
  { value: "weekly", label: "Weekly" },
  { value: "off", label: "Off" }
];

const WEEKDAYS = [
  "Sunday", "Monday", "Tuesday", "Wednesday",
  "Thursday", "Friday", "Saturday"
];

const displayName = (name) => name.replace(/_/g, " ");

const formatAmount = (value) =>
  Number(value).toLocaleString("en-MY", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const formatTime = (value) => {
  const [hours, minutes] = (value || "20:00").split(":").map(Number);
  const suffix = hours >= 12 ? "PM" : "AM";
  return `${hours % 12 || 12}:${String(minutes).padStart(2, "0")} ${suffix}`;
};

// One plain sentence telling the user exactly what the reminder will do.
const reminderSummary = (frequency, day, time) => {
  if (frequency === "off") {
    return "Reminders are off. You won't get any reminder emails or notifications.";
  }
  const when = {
    daily: `every day at ${formatTime(time)}`,
    every_3_days: `every 3 days at ${formatTime(time)}`,
    weekly: `every ${day} at ${formatTime(time)}`
  }[frequency];
  const gap = {
    daily: "that day",
    every_3_days: "in the last 3 days",
    weekly: "that week"
  }[frequency];
  return `You'll be reminded ${when} by email and in your notifications, only if you haven't logged any expenses ${gap}.`;
};

function Settings() {
  const { user } = useAuth();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [showChangePassword, setShowChangePassword] = useState(false);
  const [reminderFrequency, setReminderFrequency] = useState("off");
  const [reminderDay, setReminderDay] = useState("Sunday");
  const [reminderTime, setReminderTime] = useState("20:00");
  const [incomeCategories, setIncomeCategories] = useState([]);
  const [recurringLoading, setRecurringLoading] = useState(true);
  const [recurringEnabled, setRecurringEnabled] = useState(false);
  const [recurringAmount, setRecurringAmount] = useState("");
  const [recurringDay, setRecurringDay] = useState(1);
  const [recurringCategory, setRecurringCategory] = useState("");
  const [recurringSaving, setRecurringSaving] = useState(false);
  const [recurringSaved, setRecurringSaved] = useState(false);
  const [recurringError, setRecurringError] = useState("");
  const [bills, setBills] = useState([]);
  const [billsLoading, setBillsLoading] = useState(true);
  const [billDescription, setBillDescription] = useState("");
  const [billCategory, setBillCategory] = useState("");
  const [billAmount, setBillAmount] = useState("");
  const [billDay, setBillDay] = useState(1);
  const [billSaving, setBillSaving] = useState(false);
  const [billError, setBillError] = useState("");
  const [editingBill, setEditingBill] = useState(null);
  const [billToDelete, setBillToDelete] = useState(null);
  const [deletingBill, setDeletingBill] = useState(false);
  const [categories, setCategories] = useState([]);
  const [categoriesLoading, setCategoriesLoading] = useState(true);
  const [categoriesError, setCategoriesError] = useState("");
  const [savingCategoryId, setSavingCategoryId] = useState(null);
  const [categoryToDelete, setCategoryToDelete] = useState(null);
  const [deletingCategory, setDeletingCategory] = useState(false);

  const loadCategories = () => {
    setCategoriesLoading(true);
    setCategoriesError("");

    apiRequest(`/categories?user_id=${user.user_id}&type=Expense`)
      .then((data) => setCategories(data.categories))
      .catch((err) => setCategoriesError(err.message))
      .finally(() => setCategoriesLoading(false));
  };

  // eslint-disable-next-line react-hooks/set-state-in-effect -- standard fetch-on-mount loading pattern
  useEffect(loadCategories, [user.user_id]);

  const sortedCategories = [...categories].sort((a, b) => {
    if (a.name === "Others" || a.name === "Other") return 1;
    if (b.name === "Others" || b.name === "Other") return -1;
    return displayName(a.name).localeCompare(displayName(b.name));
  });

  // Only categories the user created can be deleted; their transactions move to Others.
  const handleDeleteCategory = async () => {
    const category = categoryToDelete;
    setDeletingCategory(true);
    setCategoriesError("");

    try {
      await apiRequest(`/categories/${category.category_id}?user_id=${user.user_id}`, {
        method: "DELETE"
      });

      setCategories((current) => current.filter((item) => item.category_id !== category.category_id));
      setCategoryToDelete(null);
      showToast({
        tone: "success",
        text: `${displayName(category.name)} was deleted. Its transactions are now under Others.`
      });
    }

    catch (err) {
      setCategoriesError(err.message);
      setCategoryToDelete(null);
    }

    finally {
      setDeletingCategory(false);
    }
  };

  const handleSpendingTypeChange = async (category, nextSpendingType) => {
    if (nextSpendingType === category.spending_type) return;

    setSavingCategoryId(category.category_id);
    setCategoriesError("");

    try {
      await apiRequest(`/categories/${category.category_id}`, {
        method: "PUT",
        body: JSON.stringify({ user_id: user.user_id, spending_type: nextSpendingType })
      });

      setCategories((current) => current.map((item) =>
        item.category_id === category.category_id
          ? { ...item, spending_type: nextSpendingType }
          : item
      ));

      // Saved straight away (no Save button), so confirm it
      showToast({
        tone: "success",
        text: `${displayName(category.name)} is now ${nextSpendingType}.`
      });
    }

    catch (err) {
      setCategoriesError(err.message);
    }

    finally {
      setSavingCategoryId(null);
    }
  };

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- standard fetch-on-mount loading pattern
    setLoading(true);
    setError("");

    apiRequest(`/preferences?user_id=${user.user_id}`)
      .then((data) => {
        setReminderFrequency(data.preferences.reminder_frequency || "off");
        setReminderDay(data.preferences.reminder_day || "Sunday");
        setReminderTime(data.preferences.reminder_time || "20:00");
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, [user.user_id]);

  const handleSave = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError("");
    setSaved(false);

    try {
      await apiRequest("/preferences", {
        method: "PUT",
        body: JSON.stringify({
          user_id: user.user_id,
          reminder_frequency: reminderFrequency,
          reminder_day: reminderFrequency === "weekly" ? reminderDay : null,
          reminder_time: reminderFrequency !== "off" ? reminderTime : null
        })
      });

      setSaved(true);
    }

    catch (err) {
      setError(err.message);
    }

    finally {
      setSaving(false);
    }
  };

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- standard fetch-on-mount loading pattern
    setRecurringLoading(true);

    Promise.all([
      apiRequest(`/recurring-income?user_id=${user.user_id}`),
      apiRequest(`/categories?user_id=${user.user_id}&type=Income`)
    ])
      .then(([recurringData, categoriesData]) => {
        const settings = recurringData.settings;
        setRecurringEnabled(Boolean(settings.enabled));
        setRecurringAmount(settings.amount ? Number(settings.amount).toFixed(2) : "");
        setRecurringDay(settings.day_of_month || 1);
        setIncomeCategories(categoriesData.categories);

        setRecurringCategory(
          settings.category || categoriesData.categories[0]?.name || ""
        );
      })
      .catch((err) => setRecurringError(err.message))
      .finally(() => setRecurringLoading(false));
  }, [user.user_id]);

  const handleSaveRecurring = async (event) => {
    event.preventDefault();
    setRecurringSaving(true);
    setRecurringError("");
    setRecurringSaved(false);

    try {
      await apiRequest("/recurring-income", {
        method: "PUT",
        body: JSON.stringify({
          user_id: user.user_id,
          enabled: recurringEnabled,
          amount: Number(recurringAmount) || 0,
          day_of_month: Number(recurringDay),
          category: recurringCategory
        })
      });

      setRecurringSaved(true);
    }

    catch (err) {
      setRecurringError(err.message);
    }

    finally {
      setRecurringSaving(false);
    }
  };

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- standard fetch-on-mount loading pattern
    setBillsLoading(true);

    apiRequest(`/recurring-expenses?user_id=${user.user_id}`)
      .then((data) => setBills(data.recurring_expenses))
      .catch((err) => setBillError(err.message))
      .finally(() => setBillsLoading(false));
  }, [user.user_id]);

  // The Expenses page links here as /settings#automatic-expenses
  useEffect(() => {
    if (!loading && !billsLoading && window.location.hash === "#automatic-expenses") {
      document.getElementById("automatic-expenses")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [loading, billsLoading]);

  const resetBillForm = () => {
    setEditingBill(null);
    setBillDescription("");
    setBillAmount("");
    setBillDay(1);
    setBillCategory("");
  };

  const startEditBill = (bill) => {
    setBillError("");
    setEditingBill(bill);
    setBillDescription(bill.description || "");
    setBillCategory(bill.category);
    setBillAmount(Number(bill.amount).toFixed(2));
    setBillDay(bill.day_of_month);
  };

  // The bill's day decides whether it starts this month or next month (same rule as the backend).
  const billStartMonth = () => {
    const today = new Date();
    const start = today.getDate() < Number(billDay)
      ? today
      : new Date(today.getFullYear(), today.getMonth() + 1, 1);
    return start.toLocaleDateString("en-MY", { month: "long", year: "numeric" });
  };

  const handleAddBill = async (event) => {
    event.preventDefault();
    setBillSaving(true);
    setBillError("");

    const category = billCategory || sortedCategories[0]?.name || "";

    try {
      await apiRequest(editingBill ? `/recurring-expenses/${editingBill.recurring_id}` : "/recurring-expenses", {
        method: editingBill ? "PUT" : "POST",
        body: JSON.stringify({
          user_id: user.user_id,
          description: billDescription,
          category,
          amount: Number(billAmount) || 0,
          day_of_month: Number(billDay)
        })
      });

      const data = await apiRequest(`/recurring-expenses?user_id=${user.user_id}`);
      setBills(data.recurring_expenses);
      showToast({
        tone: "success",
        text: editingBill
          ? `${billDescription || displayName(category)} was updated. The change applies from the next time it is added.`
          : `${billDescription || displayName(category)} will be added every month.`
      });
      resetBillForm();
    }

    catch (err) {
      setBillError(err.message);
    }

    finally {
      setBillSaving(false);
    }
  };

  // Runs after the user confirms in the pop-up
  const handleDeleteBill = async () => {
    const bill = billToDelete;
    setBillError("");
    setDeletingBill(true);

    try {
      await apiRequest(`/recurring-expenses/${bill.recurring_id}?user_id=${user.user_id}`, {
        method: "DELETE"
      });

      setBills((current) => current.filter((item) => item.recurring_id !== bill.recurring_id));

      if (editingBill?.recurring_id === bill.recurring_id) {
        resetBillForm();
      }

      showToast({ tone: "success", text: `${bill.description || displayName(bill.category)} will no longer be added.` });
    }

    catch (err) {
      setBillError(err.message);
    }

    finally {
      setDeletingBill(false);
      setBillToDelete(null);
    }
  };

  if (loading) {
    return <p className="section-description">Loading settings...</p>;
  }

  return (
    <>
      <section className="card">
        <h2>
          <span className="section-icon-badge section-icon-badge-accent"><span className="material-symbols-outlined" aria-hidden="true">person</span></span>
          Account
        </h2>
        <table className="data-table">
          <tbody>
            <tr>
              <td>Name</td>
              <td>{user.name}</td>
            </tr>
            <tr>
              <td>Email</td>
              <td>{user.email}</td>
            </tr>
            <tr>
              <td>Sign-in method</td>
              <td>
                {user.auth_provider === "google" ? "Google" : "Email & Password"}
              </td>
            </tr>
          </tbody>
        </table>
        {user.auth_provider === "google" ? (
          <div className="google-account-note">
            <p className="google-account-note-title">Google Account</p>
            <p className="section-description">
              Your password is managed by Google, not Finlytics, so there's
              nothing to change here.
            </p>
            <a
              href="https://myaccount.google.com/security"
              target="_blank"
              rel="noopener noreferrer"
              className="predict-button secondary-button dashboard-link-button"
            >
              Manage Google Account
            </a>
          </div>
        ) : (
          <button
            type="button"
            className="predict-button secondary-button dashboard-link-button"
            onClick={() => setShowChangePassword(true)}
          >
            Change Password
          </button>
        )}
      </section>
      {showChangePassword && (
        <ChangePasswordModal
          userId={user.user_id}
          onClose={() => setShowChangePassword(false)}
        />
      )}

      <section className="card">
        <h2>
          <span className="section-icon-badge section-icon-badge-accent"><span className="material-symbols-outlined" aria-hidden="true">category</span></span>
          Categories
        </h2>
        <p className="section-description">
          Each category is classified as <strong>Essential</strong> (necessary expenses) or{" "}
          <strong>Discretionary</strong> (optional or lifestyle spending). Built-in categories
          marked with a lock have a fixed type. For the others, including categories you create,
          your choice decides whether the Suggested Financial Plan may suggest cutting them:
          Essential ones are never cut. Changing a type also updates previously recorded expenses;
          completed analyses are not changed.
        </p>
        {categoriesError && <p className="form-error">{categoriesError}</p>}

        {categoriesLoading ? (
          <p className="section-description">Loading...</p>
        ) : (
          <ul className="category-settings-list">
            {sortedCategories.map((category) => (
              <li className="category-settings-row" key={category.category_id}>
                <CategoryIcon category={category.name} size={30} />
                <span className="category-settings-name">{displayName(category.name)}</span>

                {/* Built-in categories the analysis always groups the same way have a fixed
                   type; only the others can be changed. */}
                {category.type_fixed ? (
                  <span
                    className={`category-settings-fixed category-settings-fixed-${category.spending_type === "Essential" ? "essential" : "discretionary"}`}
                    title="Fixed: the analysis always groups this category the same way"
                  >
                    <span className="material-symbols-outlined" aria-hidden="true">lock</span>
                    {category.spending_type}
                  </span>
                ) : (
                <div className="spending-type-toggle category-settings-toggle">
                  {["Essential", "Discretionary"].map((option) => (
                    <label key={option} className="spending-type-option">
                      <input
                        type="radio"
                        name={`category-${category.category_id}-spending-type`}
                        value={option}
                        checked={category.spending_type === option}
                        disabled={savingCategoryId === category.category_id}
                        onChange={() => handleSpendingTypeChange(category, option)}
                      />
                      <span>{option}</span>
                    </label>
                  ))}
                </div>
                )}
                {!category.is_default && (
                  <button
                    type="button"
                    className="table-icon-button table-icon-button-delete category-settings-delete"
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
        )}
        {categoryToDelete && (
          <DeleteConfirmModal
            title="Delete Category"
            icon="delete"
            message={`Delete "${displayName(categoryToDelete.name)}"? Its transactions and monthly bills will move to Others, and its budgets will be removed. Built-in categories cannot be deleted.`}
            confirmLabel="Delete Category"
            deleting={deletingCategory}
            onClose={() => setCategoryToDelete(null)}
            onConfirm={handleDeleteCategory}
          />
        )}
      </section>
      <section className="card">
        <h2>
          <span className="section-icon-badge section-icon-badge-accent"><span className="material-symbols-outlined" aria-hidden="true">notifications</span></span>
          Expense Reminders
        </h2>
        <p className="section-description">
          Get a reminder so you don't forget to log your spending.
        </p>
        <form onSubmit={handleSave}>
          <div className="form-group">
            <span className="settings-field-label" id="reminderFrequencyLabel">How often</span>
            <div className="settings-chip-row" role="radiogroup" aria-labelledby="reminderFrequencyLabel">
              {REMINDER_FREQUENCIES.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  role="radio"
                  aria-checked={reminderFrequency === option.value}
                  className={`onboarding-chip${reminderFrequency === option.value ? " onboarding-chip-selected" : ""}`}
                  onClick={() => setReminderFrequency(option.value)}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>
          {reminderFrequency === "weekly" && (
            <div className="form-group">
              <span className="settings-field-label" id="reminderDayLabel">On which day</span>
              <div className="settings-chip-row" role="radiogroup" aria-labelledby="reminderDayLabel">
                {WEEKDAYS.map((day) => (
                  <button
                    key={day}
                    type="button"
                    role="radio"
                    aria-checked={reminderDay === day}
                    aria-label={day}
                    className={`onboarding-chip settings-day-chip${reminderDay === day ? " onboarding-chip-selected" : ""}`}
                    onClick={() => setReminderDay(day)}
                  >
                    {day.slice(0, 3)}
                  </button>
                ))}
              </div>
            </div>
          )}

          {reminderFrequency !== "off" && (
            <div className="form-group">
              <label htmlFor="reminderTime" className="settings-field-label">At what time</label>
              <input
                id="reminderTime"
                type="time"
                value={reminderTime}
                onChange={(event) => setReminderTime(event.target.value)}
              />
            </div>
          )}

          <div className={`settings-summary${reminderFrequency === "off" ? " settings-summary-muted" : ""}`}>
            <span className="material-symbols-outlined" aria-hidden="true">
              {reminderFrequency === "off" ? "notifications_off" : "schedule"}
            </span>
            <p>{reminderSummary(reminderFrequency, reminderDay, reminderTime)}</p>
          </div>
          {error && <p className="form-error">{error}</p>}

          {saved && !error && (
            <p className="checkin-done-banner"><span className="material-symbols-outlined inline-icon inline-icon-inherit" aria-hidden="true">check_circle</span> Reminder settings saved.</p>
          )}

          <button type="submit" className="predict-button" disabled={saving}>
            {saving ? "Saving..." : "Save Reminder"}
          </button>
        </form>
      </section>
      <section className="card">
        <h2>
          <span className="section-icon-badge section-icon-badge-accent"><span className="material-symbols-outlined" aria-hidden="true">payments</span></span>
          Automatic Monthly Income
        </h2>
        {recurringLoading ? (
          <p className="section-description">Loading...</p>
        ) : (
          <form onSubmit={handleSaveRecurring}>
            <p className="section-description">
              If you get the same income every month (e.g. your salary), the
              system can log it for you, so you don't need to enter it manually every month.
            </p>
            <label className="checkbox-row settings-switch-row">
              <input
                type="checkbox"
                checked={recurringEnabled}
                onChange={(event) => setRecurringEnabled(event.target.checked)}
              />
              <span>Automatically add this income every month</span>
            </label>
            {recurringEnabled && (
              <>
                <div className="form-group">
                  <label htmlFor="recurringAmount" className="settings-field-label">Monthly income</label>
                  <div className="settings-amount-input">
                    <span aria-hidden="true">RM</span>
                    <input
                      id="recurringAmount"
                      type="number"
                      min="0"
                      step="0.01"
                      placeholder="0.00"
                      value={recurringAmount}
                      onChange={(event) => setRecurringAmount(event.target.value)}
                      required
                    />
                  </div>
                </div>
                <div className="settings-field-pair">
                  <div className="form-group">
                    <label htmlFor="recurringCategory" className="settings-field-label">Income source</label>
                    <select
                      id="recurringCategory"
                      value={recurringCategory}
                      onChange={(event) => setRecurringCategory(event.target.value)}
                    >
                      {incomeCategories.map((category) => (
                        <option key={category.category_id} value={category.name}>
                          {displayName(category.name)}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="form-group">
                    <label htmlFor="recurringDay" className="settings-field-label">Day received</label>
                    <select
                      id="recurringDay"
                      value={recurringDay}
                      onChange={(event) => setRecurringDay(event.target.value)}
                    >
                      {Array.from({ length: 28 }, (_, index) => index + 1).map((day) => (
                        <option key={day} value={day}>Day {day} of the month</option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="settings-summary">
                  <span className="material-symbols-outlined" aria-hidden="true">event_repeat</span>
                  <p>
                    {Number(recurringAmount) > 0
                      ? <><strong>RM{formatAmount(recurringAmount)}</strong> from {displayName(recurringCategory)} will be added on <strong>day {recurringDay}</strong> of every month.</>
                      : "Enter your monthly income to see when it will be added."}
                    {" "}This applies from this month onward. Past months are never changed.
                  </p>
                </div>
              </>
            )}

            {recurringError && <p className="form-error">{recurringError}</p>}

            {recurringSaved && !recurringError && (
              <p className="checkin-done-banner"><span className="material-symbols-outlined inline-icon inline-icon-inherit" aria-hidden="true">check_circle</span> Income settings saved.</p>
            )}

            <button type="submit" className="predict-button" disabled={recurringSaving}>
              {recurringSaving ? "Saving..." : "Save Income Settings"}
            </button>
          </form>
        )}
      </section>
      <section className="card" id="automatic-expenses">
        <h2>
          <span className="section-icon-badge section-icon-badge-accent"><span className="material-symbols-outlined" aria-hidden="true">receipt_long</span></span>
          Automatic Monthly Expenses
        </h2>
        <p className="section-description">
          For bills you pay every month (e.g. rent, phone or insurance), the system can log them
          for you as ordinary expenses, which you can still edit or delete. You can also tick
          &quot;Repeat every month&quot; when you add an expense.
        </p>
        {billsLoading ? (
          <p className="section-description">Loading...</p>
        ) : (
          <>
            {bills.length > 0 && (
              <ul className="recurring-bill-list">
                {bills.map((bill) => (
                  <li
                    key={bill.recurring_id}
                    className={`recurring-bill-item ${editingBill?.recurring_id === bill.recurring_id ? "recurring-bill-item-editing" : ""}`}
                  >
                    <CategoryIcon category={bill.category} size={34} />
                    <span className="recurring-bill-text">
                      <strong>{bill.description || displayName(bill.category)}</strong>
                      <span>{displayName(bill.category)} · RM{formatAmount(bill.amount)} on day {bill.day_of_month}</span>
                    </span>
                    <button
                      type="button"
                      className="table-icon-button table-icon-button-edit"
                      onClick={() => startEditBill(bill)}
                      aria-label={`Edit ${bill.description || displayName(bill.category)}`}
                      title="Edit this bill"
                    >
                      <span className="material-symbols-outlined" aria-hidden="true">edit</span>
                    </button>
                    <button
                      type="button"
                      className="table-icon-button table-icon-button-delete"
                      onClick={() => setBillToDelete(bill)}
                      aria-label={`Stop adding ${bill.description || displayName(bill.category)}`}
                      title="Stop adding this bill"
                    >
                      <span className="material-symbols-outlined" aria-hidden="true">delete</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <form onSubmit={handleAddBill}>
              {editingBill && (
                <p className="recurring-bill-editing-note">
                  Editing <strong>{editingBill.description || displayName(editingBill.category)}</strong>
                </p>
              )}
              <div className="settings-field-pair">
                <div className="form-group">
                  <label htmlFor="billDescription" className="settings-field-label">Bill name (optional)</label>
                  <input
                    id="billDescription"
                    type="text"
                    maxLength={60}
                    placeholder="e.g. Phone bill"
                    value={billDescription}
                    onChange={(event) => setBillDescription(event.target.value)}
                  />
                </div>
                <div className="form-group">
                  <label htmlFor="billCategory" className="settings-field-label">Category</label>
                  <select
                    id="billCategory"
                    value={billCategory || sortedCategories[0]?.name || ""}
                    onChange={(event) => setBillCategory(event.target.value)}
                  >
                    {sortedCategories.map((category) => (
                      <option key={category.category_id} value={category.name}>
                        {displayName(category.name)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="settings-field-pair">
                <div className="form-group">
                  <label htmlFor="billAmount" className="settings-field-label">Monthly amount</label>
                  <div className="settings-amount-input">
                    <span aria-hidden="true">RM</span>
                    <input
                      id="billAmount"
                      type="number"
                      min="0.01"
                      step="0.01"
                      placeholder="0.00"
                      value={billAmount}
                      onChange={(event) => setBillAmount(event.target.value)}
                      required
                    />
                  </div>
                </div>
                <div className="form-group">
                  <label htmlFor="billDay" className="settings-field-label">Day paid</label>
                  <select
                    id="billDay"
                    value={billDay}
                    onChange={(event) => setBillDay(event.target.value)}
                  >
                    {Array.from({ length: 28 }, (_, index) => index + 1).map((day) => (
                      <option key={day} value={day}>Day {day} of the month</option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="settings-summary">
                <span className="material-symbols-outlined" aria-hidden="true">event_repeat</span>
                <p>
                  {Number(billAmount) <= 0
                    ? "Enter the monthly amount to see when the bill will be added."
                    : editingBill
                      ? <>From the next time it is added, <strong>RM{formatAmount(billAmount)}</strong> will be added on <strong>day {billDay}</strong> of every month.</>
                      : <><strong>RM{formatAmount(billAmount)}</strong> will be added as an expense on <strong>day {billDay}</strong> of every month, starting {billStartMonth()}.</>}
                  {" "}Past months are never changed.
                </p>
              </div>

              {billError && <p className="form-error">{billError}</p>}

              <div className="recurring-bill-actions">
                {editingBill && (
                  <button type="button" className="predict-button secondary-button" onClick={resetBillForm} disabled={billSaving}>
                    Cancel
                  </button>
                )}
                <button type="submit" className="predict-button" disabled={billSaving}>
                  {billSaving
                    ? (editingBill ? "Saving..." : "Adding...")
                    : (editingBill ? "Save Changes" : "Add Monthly Expense")}
                </button>
              </div>
            </form>
          </>
        )}
        {billToDelete && (
          <DeleteConfirmModal
            title="Stop Monthly Expense?"
            icon="delete"
            message={`Stop adding "${billToDelete.description || displayName(billToDelete.category)}" every month? Expenses it already added stay in your records, and you can still edit or delete them on the Expenses page.`}
            details={
              <>
                <p className="delete-confirm-details-category">
                  {billToDelete.description || displayName(billToDelete.category)}
                </p>
                <p className="delete-confirm-details-amount">
                  RM{formatAmount(billToDelete.amount)} on day {billToDelete.day_of_month} of every month
                </p>
              </>
            }
            confirmLabel="Stop Expense"
            deleting={deletingBill}
            onClose={() => setBillToDelete(null)}
            onConfirm={handleDeleteBill}
          />
        )}
      </section>
    </>
  );
}

export default Settings;
