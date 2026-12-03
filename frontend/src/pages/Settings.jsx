import { useEffect, useState } from "react";

import { apiRequest } from "../api";
import { showToast } from "../components/toastEvents";
import { useAuth } from "../context/useAuth";
import ChangePasswordModal from "../components/ChangePasswordModal";
import CategoryIcon from "../components/CategoryIcon";
import DeleteConfirmModal from "../components/DeleteConfirmModal";
import RecurringItemsCard from "../components/RecurringItemsCard";
import CreateCategoryModal from "../components/CreateCategoryModal";
import RenameCategoryModal from "../components/RenameCategoryModal";
import "../App.css";
import LoadingSpinner from "../components/LoadingSpinner";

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
  const [categories, setCategories] = useState([]);
  const [categoriesLoading, setCategoriesLoading] = useState(true);
  const [categoriesError, setCategoriesError] = useState("");
  const [savingCategoryId, setSavingCategoryId] = useState(null);
  const [categoryToDelete, setCategoryToDelete] = useState(null);
  const [showCreateCategory, setShowCreateCategory] = useState(false);
  const [categoryToRename, setCategoryToRename] = useState(null);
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

  // Add Expense and Edit Budgets link here as /settings#categories
  useEffect(() => {
    if (!loading && !categoriesLoading && window.location.hash === "#categories") {
      document.getElementById("categories")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [loading, categoriesLoading]);

  const sortedCategories = [...categories].sort((a, b) => {
    if (a.name === "Others" || a.name === "Other") return 1;
    if (b.name === "Others" || b.name === "Other") return -1;
    return displayName(a.name).localeCompare(displayName(b.name));
  });

  const customCategories = sortedCategories.filter((category) => !category.is_default);
  const builtInCategories = sortedCategories.filter((category) => category.is_default);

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

  if (loading) {
    return <LoadingSpinner size="page" text="Loading your settings..." />;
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

      <section className="card" id="categories">
        <h2>
          <span className="section-icon-badge section-icon-badge-accent"><span className="material-symbols-outlined" aria-hidden="true">category</span></span>
          Categories
        </h2>
        <p className="section-description">
          Each category is classified as <strong>Essential</strong> (necessary expenses) or{" "}
          <strong>Discretionary</strong> (optional or lifestyle spending). Essential ones are never
          suggested for cuts in the Suggested Financial Plan. Changing a type also updates previously
          recorded expenses; completed analyses are not changed. Built-in categories can&apos;t be
          renamed or deleted; you can rename or delete the ones you create.
        </p>
        <button
          type="button"
          className="create-category-button"
          onClick={() => setShowCreateCategory(true)}
        >
          <span className="material-symbols-outlined" aria-hidden="true">add</span>
          Create Category
        </button>
        {categoriesError && <p className="form-error">{categoriesError}</p>}

        {categoriesLoading ? (
          <LoadingSpinner />
        ) : (
          <>
            <p className="catset-section-title">Your categories</p>
            {customCategories.length === 0 ? (
              <p className="catset-empty">
                You haven&apos;t created any categories yet. Press <strong>Create Category</strong> to add one.
              </p>
            ) : (
              <ul className="catset-cards">
                {customCategories.map((category) => (
                  <li className="catset-card" key={category.category_id}>
                    <div className="catset-card-head">
                      <CategoryIcon category={category.name} size={32} />
                      <span className="catset-card-name">{displayName(category.name)}</span>
                      <span className="catset-card-actions">
                        <button
                          type="button"
                          className="table-icon-button table-icon-button-edit category-settings-rename"
                          onClick={() => setCategoryToRename(category)}
                          aria-label={`Rename ${displayName(category.name)}`}
                          title="Rename this category"
                        >
                          <span className="material-symbols-outlined" aria-hidden="true">edit</span>
                        </button>
                        <button
                          type="button"
                          className="table-icon-button table-icon-button-delete category-settings-delete"
                          onClick={() => setCategoryToDelete(category)}
                          aria-label={`Delete ${displayName(category.name)}`}
                          title="Delete this category"
                        >
                          <span className="material-symbols-outlined" aria-hidden="true">delete</span>
                        </button>
                      </span>
                    </div>
                    <div className="spending-type-toggle spending-type-toggle-equal catset-card-toggle">
                      {["Essential", "Discretionary"].map((option) => (
                        <label
                          key={option}
                          className={`spending-type-option ${category.spending_type === option ? "spending-type-option-selected" : ""}`}
                        >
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
                  </li>
                ))}
              </ul>
            )}

            <p className="catset-section-title">Built-in categories</p>
            <ul className="catset-tiles">
              {builtInCategories.map((category) => (
                <li
                  className="catset-tile"
                  key={category.category_id}
                  title={category.type_fixed
                    ? "Built-in: the spending behaviour model always groups this category the same way, so its type can't change."
                    : "Built-in: every account has it, so it can't be renamed or deleted. You can choose its type."}
                >
                  <CategoryIcon category={category.name} size={28} />
                  <span className="catset-tile-text">
                    <span className="catset-tile-name">{displayName(category.name)}</span>
                    {/* Built-in categories the analysis always groups the same way have a fixed
                       type; only the others (Transfer, Others) can be changed. */}
                    {category.type_fixed ? (
                      <span className={`catset-tile-type catset-tile-type-${category.spending_type === "Essential" ? "essential" : "discretionary"}`}>
                        {category.spending_type}
                      </span>
                    ) : (
                      <select
                        className={`catset-tile-select catset-tile-type-${category.spending_type === "Essential" ? "essential" : "discretionary"}`}
                        value={category.spending_type}
                        disabled={savingCategoryId === category.category_id}
                        onChange={(event) => handleSpendingTypeChange(category, event.target.value)}
                        aria-label={`Type of ${displayName(category.name)}`}
                      >
                        <option value="Essential">Essential</option>
                        <option value="Discretionary">Discretionary</option>
                      </select>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}
        {showCreateCategory && (
          <CreateCategoryModal
            userId={user.user_id}
            type="Expense"
            onClose={() => setShowCreateCategory(false)}
            onCreated={(newCategory) => {
              setShowCreateCategory(false);
              loadCategories();
              showToast({ tone: "success", text: `${displayName(newCategory.name)} was added.` });
            }}
          />
        )}
        {categoryToRename && (
          <RenameCategoryModal
            userId={user.user_id}
            category={categoryToRename}
            onClose={() => setCategoryToRename(null)}
            onRenamed={(category, newName) => {
              setCategoryToRename(null);
              loadCategories();
              showToast({ tone: "success", text: `${displayName(category.name)} was renamed to ${newName}.` });
            }}
          />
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
      <RecurringItemsCard userId={user.user_id} type="Income" refreshKey={categories} />
      <RecurringItemsCard userId={user.user_id} type="Expense" refreshKey={categories} />
    </>
  );
}

export default Settings;
