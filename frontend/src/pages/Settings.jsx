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
  return `You'll be reminded ${when} by email and in the notification bell, only if you haven't logged any expenses ${gap}.`;
};


function Settings() {

  const { user } = useAuth();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [testSending, setTestSending] = useState(false);
  const [testResult, setTestResult] = useState(null);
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

  const handleSendTest = async () => {

    setTestSending(true);
    setTestResult(null);

    try {

      const data = await apiRequest("/reminders/test", {
        method: "POST",
        body: JSON.stringify({ user_id: user.user_id })
      });

      setTestResult({ ok: true, text: `Test email sent to ${data.email}. Check your inbox (and spam folder).` });

    }

    catch (err) {

      // "Failed to fetch" = no reply from the server at all (it isn't
      // running, is still waking up, or timed out while sending)
      setTestResult({
        ok: false,
        text: err instanceof TypeError
          ? "Couldn't reach the server, or it took too long to send the email. Make sure the backend is running and try again."
          : err.message
      });

    }

    finally {

      setTestSending(false);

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
          Expense Reminders
        </h2>

        <p className="section-description">
          Get a reminder to log your spending, so your budgets and AI spending
          analysis stay accurate.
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

          {reminderFrequency !== "off" && (
            <div className="settings-test-row">
              <button
                type="button"
                className="settings-test-button"
                onClick={handleSendTest}
                disabled={testSending}
              >
                <span className="material-symbols-outlined" aria-hidden="true">forward_to_inbox</span>
                {testSending ? "Sending..." : "Send me a test email"}
              </button>
              {testResult && (
                <span className={testResult.ok ? "settings-test-ok" : "form-error"}>{testResult.text}</span>
              )}
            </div>
          )}

          {error && <p className="form-error">{error}</p>}

          {saved && !error && (
            <p className="checkin-done-banner">✓ Reminder settings saved.</p>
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
              system can log it for you, so you don't need to re-enter it by hand.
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
                      ? <><strong>RM {formatAmount(recurringAmount)}</strong> from {displayName(recurringCategory)} will be added on <strong>day {recurringDay}</strong> of every month.</>
                      : "Enter your monthly income to see when it will be added."}
                    {" "}This applies from this month onward. Past months are never changed.
                  </p>
                </div>

              </>

            )}

            {recurringError && <p className="form-error">{recurringError}</p>}

            {recurringSaved && !recurringError && (
              <p className="checkin-done-banner">✓ Income settings saved.</p>
            )}

            <button type="submit" className="predict-button" disabled={recurringSaving}>
              {recurringSaving ? "Saving..." : "Save Income Settings"}
            </button>

          </form>

        )}

      </section>

    </>

  );

}

export default Settings;
