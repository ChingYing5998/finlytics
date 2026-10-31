import { useEffect, useState } from "react";

import { apiRequest } from "../api";
import { useAuth } from "../context/useAuth";
import ChangePasswordModal from "../components/ChangePasswordModal";
import CategoryIcon from "../components/CategoryIcon";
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

const displayName = (name) => (name === "Eating_Out" ? "Eating Out" : name);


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

  const [categories, setCategories] = useState([]);
  const [categoriesLoading, setCategoriesLoading] = useState(true);
  const [categoriesError, setCategoriesError] = useState("");
  const [savingCategoryId, setSavingCategoryId] = useState(null);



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
        setRecurringAmount(settings.amount || "");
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
              Your password is managed by Google, not Finlytics - there's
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
          Every expense category has a Spending Type that's automatically
          applied to every expense recorded under it -{" "}
          <strong>Essential</strong> for regular or necessary needs,{" "}
          <strong>Discretionary</strong> for optional or lifestyle spending.
          Change a category's type below and it updates every expense
          already recorded in it too.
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

              </li>

            ))}

          </ul>

        )}

      </section>

      <section className="card">

        <h2>
          <span className="section-icon-badge section-icon-badge-accent"><span className="material-symbols-outlined" aria-hidden="true">notifications</span></span>
          Preferences &amp; Reminders
        </h2>

        <form onSubmit={handleSave}>

          <div className="form-group">

            <label htmlFor="reminderFrequency">Reminder frequency</label>

            <select
              id="reminderFrequency"
              value={reminderFrequency}
              onChange={(event) => setReminderFrequency(event.target.value)}
            >
              {REMINDER_FREQUENCIES.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>

          </div>

          {reminderFrequency === "weekly" && (

            <div className="form-group">

              <label htmlFor="reminderDay">Reminder day</label>

              <select
                id="reminderDay"
                value={reminderDay}
                onChange={(event) => setReminderDay(event.target.value)}
              >
                {WEEKDAYS.map((day) => (
                  <option key={day} value={day}>{day}</option>
                ))}
              </select>

            </div>

          )}

          {reminderFrequency !== "off" && (

            <div className="form-group">

              <label htmlFor="reminderTime">Reminder time</label>

              <input
                id="reminderTime"
                type="time"
                value={reminderTime}
                onChange={(event) => setReminderTime(event.target.value)}
              />

            </div>

          )}

          {reminderFrequency !== "off" && (
            <p className="form-hint">
              If you haven&apos;t logged any expenses by this time, you&apos;ll get a reminder email and a
              reminder in the app&apos;s notification bell.
            </p>
          )}

          {error && <p className="form-error">{error}</p>}

          {saved && !error && (
            <p className="checkin-done-banner">✓ Settings saved.</p>
          )}

          <button type="submit" className="predict-button" disabled={saving}>
            {saving ? "Saving..." : "Save Settings"}
          </button>

        </form>

      </section>

      <section className="card">

        <h2>
          <span className="section-icon-badge section-icon-badge-accent"><span className="material-symbols-outlined" aria-hidden="true">payments</span></span>
          Financial Preferences
        </h2>

        {recurringLoading ? (

          <p className="section-description">Loading...</p>

        ) : (

          <form onSubmit={handleSaveRecurring}>

            <p className="section-description">
              A default income the system logs for you automatically each
              month, so you don't need to re-enter it by hand.
            </p>

            <label className="checkbox-row">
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
                  <label htmlFor="recurringAmount">Monthly income</label>
                  <input
                    id="recurringAmount"
                    type="number"
                    min="0"
                    step="0.01"
                    value={recurringAmount}
                    onChange={(event) => setRecurringAmount(event.target.value)}
                    required
                  />
                </div>

                <div className="form-group">
                  <label htmlFor="recurringCategory">Income source</label>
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
                  <label htmlFor="recurringDay">Day received</label>
                  <select
                    id="recurringDay"
                    value={recurringDay}
                    onChange={(event) => setRecurringDay(event.target.value)}
                  >
                    {Array.from({ length: 28 }, (_, index) => index + 1).map((day) => (
                      <option key={day} value={day}>{day}</option>
                    ))}
                  </select>
                </div>

              </>

            )}

            {recurringError && <p className="form-error">{recurringError}</p>}

            {recurringSaved && !recurringError && (
              <p className="checkin-done-banner">✓ Settings saved.</p>
            )}

            <p className="section-description">
              Changes apply from the current month onward - past months are
              never changed.
            </p>

            <button type="submit" className="predict-button" disabled={recurringSaving}>
              {recurringSaving ? "Saving..." : "Save Settings"}
            </button>

          </form>

        )}

      </section>

    </>

  );

}

export default Settings;
