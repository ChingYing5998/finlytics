import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";

import { apiRequest } from "../api";
import { useAuth } from "../context/useAuth";
import MonthNav, { getCurrentMonthStr, shiftMonthStr } from "../components/MonthNav";
import IncomeExpensesChart from "../components/IncomeExpensesChart";
import ExpenseCalendar from "../components/ExpenseCalendar";
import AddExpenseModal from "../components/AddExpenseModal";
import { BudgetProgressCard, SavingsGoalsCard } from "../components/DashboardProgressCards";
import { getCategoryMeta, splitFundingSource } from "../components/CategoryDonutCard";
import { formatMonthLabel, featureDisplayName } from "./aiAnalysisShared";
import CategoryIcon from "../components/CategoryIcon";
import LeftoverPrompt from "../components/LeftoverPrompt";
import ProgressSection from "../components/ProgressSection";
import { clearLeftoverReminder, leftoverReminderActive } from "../components/leftoverReminder";
import "../App.css";


const BEHAVIOUR_META = {
  Healthy: { face: "sentiment_satisfied", className: "badge-healthy" },
  Moderate: { face: "sentiment_neutral", className: "badge-moderate" },
  Unhealthy: { face: "sentiment_dissatisfied", className: "badge-unhealthy" }
};

// Period wording for the savings-goal reminder
const GOAL_PERIOD_PHRASE = { Daily: "today", Weekly: "this week", Monthly: "this month" };

// Live alerts already use line-icon names; notifications saved in the
// database (e.g. "goal reached") still store an emoji, mapped here
const NOTIFICATION_SYMBOLS = { "🎉": "celebration" };

const BEHAVIOUR_SHORT_CAPTIONS = {
  Healthy: "Your spending pattern is currently classified as Healthy.",
  Moderate: "Your spending pattern is currently classified as Moderate.",
  Unhealthy: "Your spending pattern is currently classified as Unhealthy."
};

const FEATURE_MAIN_FACTOR_CAPTIONS = {
  Savings_Rate: "You are maintaining a good balance between spending and saving.",
  Expense_Ratio: "Your overall expense ratio is the main driver of this classification.",
  Essential_Spending_Ratio: "Your spending pattern shows a higher proportion of essential spending."
};

const formatCurrency = (amount) =>
  `RM${Number(amount).toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  })}`;

const formatPercent1 = (ratio) =>
  `${(ratio * 100).toFixed(1)}%`;

const pad2 = (n) => String(n).padStart(2, "0");

// Date/toISOString converts to UTC, which silently shifts the
// calendar date by a day in any timezone ahead or behind UTC.
const toLocalDateStr = (date) =>
  `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;

const todayStr = () => toLocalDateStr(new Date());

const defaultDateForMonth = (monthStr) =>
  monthStr === getCurrentMonthStr() ? todayStr() : `${monthStr}-01`;

// SQLite's datetime('now') stores UTC as "YYYY-MM-DD HH:MM:SS" (space
// separator, no zone) - Date() won't parse that as UTC on its own, so
// it's reshaped into an ISO string first before converting to the
// viewer's local time.
const formatNotificationTime = (sqliteTimestamp) => {

  if (!sqliteTimestamp) return "";

  const date = new Date(`${sqliteTimestamp.replace(" ", "T")}Z`);

  if (Number.isNaN(date.getTime())) return "";

  const time = date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

  if (date.toDateString() === new Date().toDateString()) {
    return `Today, ${time}`;
  }

  const day = date.toLocaleDateString(undefined, { day: "numeric", month: "short" });

  return `${day}, ${time}`;

};

const getGreeting = () => {

  const hour = new Date().getHours();

  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";

  return "Good evening";

};

const TrendBadge = ({ percent }) => {

  if (percent === null || percent === undefined || !Number.isFinite(percent)) {
    return null;
  }

  const isUp = percent >= 0;

  return (
    <span className={`trend-badge ${isUp ? "trend-badge-up" : "trend-badge-down"}`}>
      {isUp ? "▲" : "▼"} {Math.abs(percent).toFixed(0)}%
    </span>
  );

};


function Dashboard() {

  const { user } = useAuth();
  const navigate = useNavigate();

  // Live budget/balance alerts have no DB row (they're recomputed from
  // numbers the Dashboard already has, not persisted) - so "read" for
  // them lives in localStorage instead, keyed by the exact alert text.
  // If the underlying numbers change, the signature changes too and
  // the alert goes unread again automatically.
  const liveReadStorageKey = `finlytics_read_live_notifs_${user.user_id}`;

  const [readLiveSignatures, setReadLiveSignatures] = useState(() => {
    try {
      const stored = localStorage.getItem(liveReadStorageKey);
      return stored ? new Set(JSON.parse(stored)) : new Set();
    } catch {
      return new Set();
    }
  });

  // Budget nudge dismissal - separate from readLiveSignatures above,
  // since "dismissed" here must hide the banner outright rather than
  // just mark it read. Tracks how many times it's been dismissed per
  // month, so a second nudge (around day 5-7) can show once before
  // going quiet for the rest of that month. Keyed by "month:kind"
  // rather than just month - "no budget yet" and "budget incomplete"
  // are different nudges with their own dismiss counts, so dismissing
  // one doesn't silently dismiss the other if the month's budget state
  // changes from one to the other later.
  const budgetNudgeStorageKey = `finlytics_budget_nudge_dismissed_${user.user_id}`;

  const [budgetNudgeDismissals, setBudgetNudgeDismissals] = useState(() => {
    try {
      const stored = localStorage.getItem(budgetNudgeStorageKey);
      return stored ? JSON.parse(stored) : {};
    } catch {
      return {};
    }
  });

  const dismissBudgetNudge = (dismissKey) => {

    setBudgetNudgeDismissals((current) => {

      const next = { ...current, [dismissKey]: (current[dismissKey] || 0) + 1 };

      try {
        localStorage.setItem(budgetNudgeStorageKey, JSON.stringify(next));
      } catch {
        // Same best-effort as readLiveSignatures - just won't survive a reload.
      }

      return next;

    });

  };

  // One-time "you haven't set a budget yet" tip shown right after the
  // first expense logged in a no-budget month - separate from the
  // nudge banner above (which is day-of-month gated): this fires once,
  // the moment it's actually relevant, and never again that month
  // regardless of how many more expenses get added.
  const expenseBudgetTipStorageKey = `finlytics_expense_budget_tip_shown_${user.user_id}`;

  const [expenseBudgetTipShown, setExpenseBudgetTipShown] = useState(() => {
    try {
      const stored = localStorage.getItem(expenseBudgetTipStorageKey);
      return stored ? JSON.parse(stored) : {};
    } catch {
      return {};
    }
  });

  const [expenseBudgetTipMonth, setExpenseBudgetTipMonth] = useState(null);

  const markExpenseBudgetTipShown = (month) => {

    setExpenseBudgetTipShown((current) => {

      if (current[month]) return current;

      const next = { ...current, [month]: true };

      try {
        localStorage.setItem(expenseBudgetTipStorageKey, JSON.stringify(next));
      } catch {
        // Best-effort, same as above.
      }

      return next;

    });

  };

  const [summary, setSummary] = useState(null);
  const [budgetData, setBudgetData] = useState(null);
  const [expenseCategoryCount, setExpenseCategoryCount] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selectedMonth, setSelectedMonth] = useState(getCurrentMonthStr());

  const [trendMonths, setTrendMonths] = useState(6);
  const [trendsData, setTrendsData] = useState(null);

  const [notifOpen, setNotifOpen] = useState(false);
  const [persistedNotifications, setPersistedNotifications] = useState([]);

  const [monthExpenses, setMonthExpenses] = useState([]);
  const [monthExpensesLoading, setMonthExpensesLoading] = useState(true);
  const [selectedDate, setSelectedDate] = useState(() => defaultDateForMonth(getCurrentMonthStr()));

  const [donutRange, setDonutRange] = useState("this");
  const [prevMonthExpenses, setPrevMonthExpenses] = useState(null);
  const [prevMonthLoading, setPrevMonthLoading] = useState(false);

  const [modalState, setModalState] = useState(null);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- keeps the selected day inside the month being viewed
    setSelectedDate(defaultDateForMonth(selectedMonth));
  }, [selectedMonth]);

  useEffect(() => {

    apiRequest(`/financial-trends?user_id=${user.user_id}&months=${trendMonths}`)
      .then((data) => setTrendsData(data))
      .catch(() => setTrendsData(null));

  }, [user.user_id, trendMonths]);

  // Reminder settings (Settings -> Preferences & Reminders), for the
  // in-app "log your expenses" reminder in the bell
  const [reminderPrefs, setReminderPrefs] = useState(null);

  useEffect(() => {

    apiRequest(`/preferences?user_id=${user.user_id}`)
      .then((data) => setReminderPrefs(data.preferences || null))
      .catch(() => setReminderPrefs(null));

  }, [user.user_id]);

  // Persisted events (e.g. a savings goal reaching its target) - raised
  // once, backend-side, at the moment they happen, unlike the budget/
  // balance alerts below which stay purely derived on every render.
  useEffect(() => {

    apiRequest(`/notifications?user_id=${user.user_id}`)
      .then((data) => setPersistedNotifications(data.notifications))
      .catch(() => setPersistedNotifications([]));

  }, [user.user_id]);

  // Opening the bell just shows the list - a user might open it to
  // look without having dealt with everything in it, so nothing gets
  // marked read until they act on a notification (or hit "Mark all
  // as read" below).
  const handleBellClick = () => setNotifOpen((current) => !current);

  // Adds signatures to the locally-tracked "read" set for live alerts
  // (no DB row to update for those) and persists it so it survives a
  // reload - the same alert text won't come back marked unread until
  // the underlying numbers actually change.
  const markLiveSignaturesRead = (signatures) => {

    if (signatures.length === 0) return;

    setReadLiveSignatures((current) => {

      const next = new Set(current);
      signatures.forEach((signature) => next.add(signature));

      try {
        localStorage.setItem(liveReadStorageKey, JSON.stringify([...next]));
      } catch {
        // localStorage can throw (private browsing, blocked storage) -
        // the read state just won't survive a reload in that case.
      }

      return next;

    });

  };

  // Marks a single notification read, e.g. because the user noticed it
  // in the list - doesn't touch any of the others. Persisted
  // notifications (a real DB row) sync to the backend; live budget/
  // balance alerts have no row, so they're tracked locally instead.
  const markNotificationRead = (notification) => {

    if (!notification.notificationId) {
      markLiveSignaturesRead([notification.signature]);
      return;
    }

    setPersistedNotifications((items) =>
      items.map((item) =>
        item.notification_id === notification.notificationId ? { ...item, is_read: 1 } : item
      )
    );

    apiRequest(`/notifications/${notification.notificationId}/read`, {
      method: "PUT",
      body: JSON.stringify({ user_id: user.user_id })
    }).catch(() => {
      // Best-effort - a failed sync here isn't worth surfacing to the
      // user, the badge will just reflect the server's state again
      // next time notifications are refetched.
    });

  };

  // Clicking a notification both marks it read and takes the user to
  // the page it's about - closing the dropdown first so it doesn't
  // linger open over whatever page they land on.
  const handleNotificationClick = (notification) => {

    markNotificationRead(notification);
    setNotifOpen(false);

    if (notification.link) {
      navigate(notification.link);
    }

  };

  // "Mark all as read" button - a convenience for clearing everything
  // at once, separate from clicking through each notification. Covers
  // both persisted notifications and live alerts currently on screen.
  const markAllNotificationsRead = () => {

    setPersistedNotifications((items) =>
      items.map((item) => ({ ...item, is_read: 1 }))
    );

    apiRequest("/notifications/read-all", {
      method: "PUT",
      body: JSON.stringify({ user_id: user.user_id })
    }).catch(() => {
      // Best-effort, same as above.
    });

    markLiveSignaturesRead(
      notifications.filter((item) => !item.notificationId).map((item) => item.signature)
    );

  };

  // Leftover reminder: bumped to show the card again, and to re-check
  // whether the Available Balance card's button should show
  const [leftoverVersion, setLeftoverVersion] = useState(0);

  // Updates the figures without the loading screen (after money is
  // moved into a goal from the leftover reminder)
  const refreshSummary = () => {
    apiRequest(`/dashboard?user_id=${user.user_id}&month=${selectedMonth}`)
      .then(setSummary)
      .catch(() => {
        // The figures update on the next visit instead
      });
  };

  const loadDashboard = () => {

    setLoading(true);
    setError("");

    return Promise.all([
      apiRequest(`/dashboard?user_id=${user.user_id}&month=${selectedMonth}`),
      apiRequest(`/budgets?user_id=${user.user_id}&month=${selectedMonth}`)
    ])
      .then(([dashboardData, budgets]) => {
        setSummary(dashboardData);
        setBudgetData(budgets);
      })
      .catch((err) => {
        setError(err.message);
      })
      .finally(() => {
        setLoading(false);
      });

  };

  useEffect(() => {

    // eslint-disable-next-line react-hooks/set-state-in-effect -- standard fetch-on-mount/month-change loading pattern
    loadDashboard();

    // eslint-disable-next-line react-hooks/exhaustive-deps -- loadDashboard reads user.user_id and selectedMonth, which are the deps
  }, [user.user_id, selectedMonth]);

  // How many Expense categories the user has at all - doesn't change
  // per month, so it's fetched once per user rather than folded into
  // loadDashboard. Needed to tell "no budget yet" apart from "budget
  // covers some but not all categories" for the nudge below.
  useEffect(() => {

    apiRequest(`/categories?user_id=${user.user_id}&type=Expense`)
      .then((data) => setExpenseCategoryCount((data.categories || []).length))
      .catch(() => setExpenseCategoryCount(null));

  }, [user.user_id]);

  const loadMonthExpenses = () => {

    setMonthExpensesLoading(true);

    apiRequest(`/expenses?user_id=${user.user_id}&month=${selectedMonth}&type=Expense`)
      .then((data) => setMonthExpenses(data.expenses))
      .catch(() => setMonthExpenses([]))
      .finally(() => setMonthExpensesLoading(false));

  };

  // eslint-disable-next-line react-hooks/set-state-in-effect -- standard fetch-on-mount/month-change pattern
  useEffect(loadMonthExpenses, [user.user_id, selectedMonth]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- keeps the dropdown in sync with the month being viewed
    setDonutRange("this");
    setPrevMonthExpenses(null);
  }, [selectedMonth]);

  useEffect(() => {

    if (donutRange !== "last" || prevMonthExpenses !== null || prevMonthLoading) return;

    // eslint-disable-next-line react-hooks/set-state-in-effect -- lazy-loads last month's data only once "Last Month" is picked
    setPrevMonthLoading(true);

    const prevMonth = shiftMonthStr(selectedMonth, -1);

    apiRequest(`/expenses?user_id=${user.user_id}&month=${prevMonth}&type=Expense`)
      .then((data) => setPrevMonthExpenses(data.expenses))
      .catch(() => setPrevMonthExpenses([]))
      .finally(() => setPrevMonthLoading(false));

  }, [donutRange, prevMonthExpenses, prevMonthLoading, selectedMonth, user.user_id]);

  const reloadAfterExpenseChange = () => {
    loadDashboard();
    loadMonthExpenses();
    setPrevMonthExpenses(null);
  };

  if (loading) {
    return <p className="section-description">Loading dashboard...</p>;
  }

  if (error) {
    return (
      <section className="card error-card">
        <h2>Error</h2>
        <p>{error}</p>
      </section>
    );
  }

  const hasIncome = summary.income > 0;

  const totalSpending = summary.income_funded_expenses ?? summary.total_expenses;

  const savingsGoals = Array.isArray(summary.savings_goals) ? summary.savings_goals : [];

  const dayExpenses = monthExpenses.filter((expense) => expense.expense_date === selectedDate);
  const dayTotal = dayExpenses.reduce((sum, expense) => sum + splitFundingSource(expense).incomeFunded, 0);
  const daySavingsFundedTotal = dayExpenses.reduce((sum, expense) => sum + splitFundingSource(expense).savingsFunded, 0);
  const dayCategoryTotals = {};
  dayExpenses.forEach((expense) => {
    const { incomeFunded } = splitFundingSource(expense);
    if (incomeFunded > 0) {
      dayCategoryTotals[expense.category] = (dayCategoryTotals[expense.category] || 0) + incomeFunded;
    }
  });

  const openAddModal = (date) => setModalState({ type: "Expense", date });

  const budgetUsedRatio = budgetData?.total_budget > 0
    ? budgetData.total_actual / budgetData.total_budget
    : 0;

  const budgetRemaining = (budgetData?.total_budget || 0) - (budgetData?.total_actual || 0);

  // A gentle once-a-month nudge, not a daily nag: shown any day 1-7 if
  // never dismissed, one follow-up only from day 5 on if dismissed
  // once, then silent for the rest of the month. Two different nudges
  // share this cadence but track dismissals separately (see
  // dismissBudgetNudge above) - "none" when nothing is budgeted yet,
  // "partial" when some categories are covered but others aren't.
  // Never forces full coverage: a user who only budgets Groceries and
  // Entertainment on purpose isn't nagged to fill in the rest.
  const dayOfMonth = new Date().getDate();

  const budgetedCategoryCount = budgetData
    ? budgetData.categories.filter((category) => category.budget_amount > 0).length
    : 0;

  const unbudgetedCategoryCount = expenseCategoryCount != null
    ? Math.max(expenseCategoryCount - budgetedCategoryCount, 0)
    : 0;

  const budgetNudgeKind = !budgetData ? null
    : budgetData.total_budget === 0 ? "none"
    : (expenseCategoryCount != null && unbudgetedCategoryCount > 0) ? "partial"
    : null;

  const budgetNudgeDismissKey = `${selectedMonth}:${budgetNudgeKind}`;
  const budgetNudgeDismissCount = budgetNudgeDismissals[budgetNudgeDismissKey] || 0;

  const showBudgetNudge =
    selectedMonth === getCurrentMonthStr() &&
    Boolean(budgetNudgeKind) &&
    dayOfMonth <= 7 &&
    (
      budgetNudgeDismissCount === 0 ||
      (budgetNudgeDismissCount === 1 && dayOfMonth >= 5)
    );

  const monthLabel = formatMonthLabel(selectedMonth);

  const behaviour = summary.ai_insight?.spending_behaviour;
  const behaviourMeta = behaviour && BEHAVIOUR_META[behaviour];

  const trendMonthlySummary = trendsData?.monthly_summary || [];

  const topCategorySource = donutRange === "last" ? (prevMonthExpenses || []) : monthExpenses;
  const topCategoryTotals = {};
  topCategorySource.forEach((expense) => {
    const { incomeFunded } = splitFundingSource(expense);
    if (incomeFunded > 0) {
      topCategoryTotals[expense.category] = (topCategoryTotals[expense.category] || 0) + incomeFunded;
    }
  });
  const topCategoryEntries = Object.entries(topCategoryTotals).sort((a, b) => b[1] - a[1]);
  const topCategoryTotal = topCategoryEntries.reduce((sum, [, amount]) => sum + amount, 0);
  const topCategoryLoading = donutRange === "last" && prevMonthLoading;

  // ---- This Month's Focus: one personalised line from data the page
  // already has - the latest AI result, the month's biggest category,
  // and the single most useful next step (an over-budget category
  // first, then one close to its limit, then a pending savings goal).
  const roundedRM = (amount) => `RM${Math.round(amount).toLocaleString()}`;

  const focusTotals = {};
  monthExpenses.forEach((expense) => {
    const { incomeFunded } = splitFundingSource(expense);
    if (incomeFunded > 0) {
      focusTotals[expense.category] = (focusTotals[expense.category] || 0) + incomeFunded;
    }
  });
  const focusEntries = Object.entries(focusTotals).sort((a, b) => b[1] - a[1]);
  const focusTotal = focusEntries.reduce((sum, [, amount]) => sum + amount, 0);
  const focusTop = focusEntries[0];

  const focusBudgets = (budgetData?.categories || [])
    .filter((row) => row.budget_amount > 0)
    .map((row) => ({ ...row, used: row.actual_amount / row.budget_amount }));
  const focusOver = focusBudgets
    .filter((row) => row.used > 1)
    .sort((a, b) => (b.actual_amount - b.budget_amount) - (a.actual_amount - a.budget_amount))[0];
  const focusNear = focusBudgets
    .filter((row) => row.used >= 0.8 && row.used <= 1)
    .sort((a, b) => b.used - a.used)[0];
  const focusGoal = savingsGoals.find((goal) =>
    goal.status === "Active" && goal.contribution_amount > 0 && goal.period_remaining > 0
  );

  const focusAction = focusOver
    ? <>{getCategoryMeta(focusOver.category).label} is <strong>{roundedRM(focusOver.actual_amount - focusOver.budget_amount)} over</strong> its budget, so try to hold back on it for the rest of the month.</>
    : focusNear
      ? <>{getCategoryMeta(focusNear.category).label} has used <strong>{Math.round(focusNear.used * 100)}%</strong> of its budget. Keep an eye on it.</>
      : focusGoal
        ? <>Add <strong>{roundedRM(focusGoal.period_remaining)}</strong> to your {focusGoal.name} goal {GOAL_PERIOD_PHRASE[focusGoal.contribution_frequency] || "this month"}.</>
        : focusBudgets.length > 0
          ? <>You&apos;re within all your budgets. Keep it up.</>
          : <>Set a budget to get a spending target here.</>;

  const showFocus = Boolean(behaviour) || focusTotal > 0;

  const notifications = [];

  // Live alerts carry no DB id - "read" is tracked locally by the
  // exact text of the alert (see readLiveSignatures above), so if the
  // numbers behind it change, it's a different signature and counts
  // as unread again automatically.
  const pushLiveNotification = (entry) => {
    const signature = `${entry.id}:${entry.text}`;
    notifications.push({
      ...entry,
      notificationId: null,
      timestamp: null,
      signature,
      isRead: readLiveSignatures.has(signature)
    });
  };

  if (budgetData && budgetData.total_budget > 0) {

    if (budgetUsedRatio > 1) {
      pushLiveNotification({
        id: "budget-over",
        icon: "warning",
        tone: "danger",
        text: `You're over budget by ${formatCurrency(Math.abs(budgetRemaining))} this month.`,
        link: "/budgets"
      });
    }

    else if (budgetUsedRatio >= 0.8) {
      pushLiveNotification({
        id: "budget-warn",
        icon: "warning",
        tone: "warning",
        text: `You've used ${formatPercent1(budgetUsedRatio)} of your budget this month.`,
        link: "/budgets"
      });
    }

  }

  // Mirrors the nudge banner's condition but not its day-of-month/
  // dismiss cadence - the bell is pull-based (the user opens it), so
  // it can keep the signal available all month even after "Not Now"
  // has hidden the banner itself.
  if (selectedMonth === getCurrentMonthStr() && budgetNudgeKind === "none") {
    pushLiveNotification({
      id: "budget-missing",
      icon: "bar_chart",
      tone: "accent",
      text: `You haven't set up a budget for ${monthLabel} yet.`,
      link: "/budgets"
    });
  }

  else if (selectedMonth === getCurrentMonthStr() && budgetNudgeKind === "partial") {
    pushLiveNotification({
      id: "budget-incomplete",
      icon: "bar_chart",
      tone: "accent",
      text: `${unbudgetedCategoryCount} ${unbudgetedCategoryCount === 1 ? "category still needs" : "categories still need"} a budget for ${monthLabel}.`,
      link: "/budgets"
    });
  }

  if (summary.closing_balance < 0) {
    pushLiveNotification({
      id: "balance-negative",
      icon: "account_balance_wallet",
      tone: "danger",
      text: `Your available balance is negative by ${formatCurrency(Math.abs(summary.closing_balance))}.`,
      link: "/ai-analysis"
    });
  }

  // Savings reminder: an active goal whose contribution for the current
  // week / month / day isn't done yet. Worked out live from the goal's
  // period_remaining (database.py), so it disappears by itself as soon
  // as the user adds the rest of the amount.
  savingsGoals
    .filter((goal) =>
      goal.status === "Active" &&
      goal.contribution_amount > 0 &&
      typeof goal.period_remaining === "number" &&
      goal.period_remaining > 0
    )
    .forEach((goal) => {
      pushLiveNotification({
        id: `goal-reminder-${goal.goal_id}`,
        icon: "savings",
        tone: "accent",
        text: `Savings reminder: ${formatCurrency(goal.period_remaining)} still to add to your ${goal.name} goal ${GOAL_PERIOD_PHRASE[goal.contribution_frequency] || "this month"}.`,
        link: "/savings-goals"
      });
    });

  // Leftover reminder: money carried over from earlier months that is
  // not in a savings goal yet (same rule as the Dashboard card)
  if (
    selectedMonth === getCurrentMonthStr() &&
    leftoverReminderActive(user.user_id, selectedMonth, summary.carried_over_balance || 0)
  ) {
    pushLiveNotification({
      id: `leftover-reminder-${selectedMonth}`,
      icon: "savings",
      tone: "accent",
      text: `You have ${formatCurrency(summary.carried_over_balance)} left over from previous months. Move it into a savings goal so it counts as saved.`,
      link: "/dashboard"
    });
  }

  // Expense-logging reminder: same rule as the reminder emails
  // (reminders.py) - once the user's reminder time has passed, if
  // nothing was logged today / in the last 3 days / this week. Works on
  // any device as soon as the app is opened, even if an email was missed.
  if (reminderPrefs?.reminder_enabled && reminderPrefs.reminder_frequency !== "off") {

    const frequency = reminderPrefs.reminder_frequency;
    const now = new Date();
    const [hour, minute] = (reminderPrefs.reminder_time || "20:00").split(":").map(Number);
    const pastTime = now.getHours() * 60 + now.getMinutes() >= hour * 60 + minute;
    const isReminderDay = frequency !== "weekly" ||
      now.toLocaleDateString("en-US", { weekday: "long" }) === (reminderPrefs.reminder_day || "Sunday");
    const lookbackDays = { daily: 1, every_3_days: 3, weekly: 7 }[frequency] || 1;
    const since = new Date(now);
    since.setDate(since.getDate() - (lookbackDays - 1));
    const sinceStr = toLocalDateStr(since);
    const recentExpenses = [...monthExpenses, ...(prevMonthExpenses || [])];
    const loggedRecently = recentExpenses.some((expense) => expense.expense_date >= sinceStr);

    if (selectedMonth === getCurrentMonthStr() && pastTime && isReminderDay && !monthExpensesLoading && !loggedRecently) {
      pushLiveNotification({
        id: "log-reminder",
        icon: "edit_note",
        tone: "accent",
        text: `Reminder: you haven't logged any expenses ${{ daily: "today", every_3_days: "in the last 3 days", weekly: "this week" }[frequency] || "today"}.`,
        link: "/expenses"
      });
    }

  }

  // Goal-completion notifications are raised once, backend-side, at
  // the moment a contribution completes the goal (database.py's
  // add_goal_contribution()) - not recomputed here on every render,
  // which would otherwise re-show "goal reached" on every page load.
  persistedNotifications.forEach((item) => {
    notifications.push({
      id: `db-${item.notification_id}`,
      notificationId: item.notification_id,
      icon: item.icon,
      tone: item.tone,
      text: item.message,
      timestamp: item.created_at,
      isRead: !!item.is_read,
      link: item.type === "goal_completed" ? "/savings-goals" : null
    });
  });

  const unreadCount = notifications.filter((item) => !item.isRead).length;

  return (

    <div className="dashboard-page">

      <div className="dashboard-header">

        <div className="dashboard-header-top">

          <div>
            <h1 className="dashboard-title">{getGreeting()}, {user.name}</h1>
            <p className="dashboard-header-sub">Here's your financial overview for {monthLabel}.</p>
          </div>

          <div className="dashboard-header-controls">

            <MonthNav month={selectedMonth} onChange={setSelectedMonth} />

            <div className="notif-bell-wrap">

                            <button
                type="button"
                className="notif-bell-button"
                onClick={handleBellClick}
                aria-label="Notifications"
              >
                <span className="material-symbols-outlined" aria-hidden="true">notifications</span>
                {unreadCount > 0 && (
                  <span className="notif-bell-badge">{unreadCount}</span>
                )}
              </button>

              {notifOpen && (

                <>

                  <div className="notif-backdrop" onClick={() => setNotifOpen(false)} />

                  <div className="notif-dropdown">

                    <h4 className="notif-dropdown-title">Notifications</h4>

                    {notifications.length === 0 ? (

                      <p className="section-description">You're all caught up.</p>

                    ) : (

                      <ul className="notif-list">

                        {notifications.map((notification) => (

                          <li
                            className={`notif-item notif-item-${notification.tone} notif-item-clickable`}
                            key={notification.id}
                            onClick={() => handleNotificationClick(notification)}
                          >
                            <span className="notif-item-icon">
                              <span className="material-symbols-outlined" aria-hidden="true">
                                {NOTIFICATION_SYMBOLS[notification.icon] || notification.icon}
                              </span>
                            </span>
                            <span className="notif-item-body">
                              <span className="notif-item-text">{notification.text}</span>
                              {notification.timestamp && (
                                <span className="notif-item-time">{formatNotificationTime(notification.timestamp)}</span>
                              )}
                            </span>
                            {!notification.isRead && <span className="notif-item-dot" aria-hidden="true" />}
                          </li>

                        ))}

                      </ul>

                    )}

                    {unreadCount > 0 && (
                      <button
                        type="button"
                        className="notif-mark-all-button"
                        onClick={markAllNotificationsRead}
                      >
                        Mark all as read
                      </button>
                    )}

                  </div>

                </>

              )}

            </div>

            <button
              type="button"
              className="predict-button dashboard-header-action-button"
              onClick={() => openAddModal(selectedDate)}
            >
              + Add Expense
            </button>

          </div>

        </div>

      </div>

      {!hasIncome && (

        <div className="budget-nudge-card income-nudge-card">

          <span className="budget-nudge-icon">
            <span className="material-symbols-outlined" aria-hidden="true">payments</span>
          </span>

          <div className="budget-nudge-body">
            <p className="budget-nudge-title">No income logged for {monthLabel} yet</p>
            <p className="budget-nudge-text">
              The figures below show RM0 until you add this month&apos;s income.
            </p>
          </div>

          <div className="budget-nudge-actions">
            <Link to="/expenses" className="predict-button predict-button--compact">
              Log Income
            </Link>
          </div>

        </div>

      )}

      {/* Start of the month: offer to move last month's leftover
          money into a savings goal */}
      {selectedMonth === getCurrentMonthStr() && summary.previous_month && (
        <LeftoverPrompt
          key={`${summary.previous_month}-${leftoverVersion}`}
          userId={user.user_id}
          currentMonth={selectedMonth}
          previousMonth={summary.previous_month}
          leftover={summary.carried_over_balance || 0}
          goals={savingsGoals}
          onHide={() => setLeftoverVersion((version) => version + 0.5)}
          onMoved={refreshSummary}
        />
      )}

      {showBudgetNudge && (

        <div className="budget-nudge-card">

          <span className="budget-nudge-icon"><span className="material-symbols-outlined" aria-hidden="true">bar_chart</span></span>

          <div className="budget-nudge-body">
            {budgetNudgeKind === "partial" ? (
              <>
                <p className="budget-nudge-title">Complete your {monthLabel} budget</p>
                <p className="budget-nudge-text">
                  You've set budgets for {budgetedCategoryCount}{" "}
                  {budgetedCategoryCount === 1 ? "category" : "categories"}.{" "}
                  {unbudgetedCategoryCount}{" "}
                  {unbudgetedCategoryCount === 1 ? "category doesn't" : "categories don't"}{" "}
                  have a budget yet.
                </p>
              </>
            ) : (
              <>
                <p className="budget-nudge-title">Set up your {monthLabel} budget</p>
                <p className="budget-nudge-text">
                  Set spending limits to help track your expenses throughout the month.
                </p>
              </>
            )}
          </div>

          <div className="budget-nudge-actions">
            <Link to="/budgets" className="predict-button predict-button--compact">
              {budgetNudgeKind === "partial" ? "Review Budget" : "Set Monthly Budget"}
            </Link>
            <button
              type="button"
              className="predict-button predict-button--compact secondary-button"
              onClick={() => dismissBudgetNudge(budgetNudgeDismissKey)}
            >
              Not Now
            </button>
          </div>

        </div>

      )}

      {expenseBudgetTipMonth === selectedMonth && (

        <div className="budget-nudge-card budget-nudge-card-compact">

          <span className="budget-nudge-icon"><span className="material-symbols-outlined" aria-hidden="true">lightbulb</span></span>

          <div className="budget-nudge-body">
            <p className="budget-nudge-title">You haven't set a budget for {monthLabel} yet</p>
            <p className="budget-nudge-text">
              Set one to compare your spending with your planned limits.
            </p>
          </div>

          <div className="budget-nudge-actions">
            <Link
              to="/budgets"
              className="predict-button predict-button--compact"
              onClick={() => setExpenseBudgetTipMonth(null)}
            >
              Set Budget
            </Link>
            <button
              type="button"
              className="predict-button predict-button--compact secondary-button"
              onClick={() => setExpenseBudgetTipMonth(null)}
            >
              Not Now
            </button>
          </div>

        </div>

      )}

      {showFocus && (

        <div className="focus-banner">

          <span className="focus-banner-icon" aria-hidden="true">
            <span className="material-symbols-outlined">track_changes</span>
          </span>

          <div>
            <p className="focus-banner-title">This Month&apos;s Focus</p>
            <p className="focus-banner-text">
              {behaviour && <>Your latest analysis says your spending is <strong>{behaviour}</strong>. </>}
              {focusTop && (
                <>Your biggest spending this month is <strong>{getCategoryMeta(focusTop[0]).label}</strong>{" "}
                ({Math.round((focusTop[1] / focusTotal) * 100)}%). </>
              )}
              {focusAction}
            </p>
          </div>

        </div>

      )}

      <div className="stat-grid">

        <div className="stat-card stat-card-income">
          <div className="stat-card-top">
            <span className="stat-card-icon">
              <span className="material-symbols-outlined" aria-hidden="true">payments</span>
            </span>
            <span className="stat-label">Monthly Income</span>
            {Number.isFinite(summary.trends?.income) && summary.income > 0 && (
              <div className="stat-card-trend">
                <TrendBadge percent={summary.trends.income} />
                <span className="stat-card-trend-sub">vs last month</span>
              </div>
            )}
          </div>
          <span className="stat-value">{formatCurrency(summary.income)}</span>
          <span className="stat-card-count">{summary.transaction_counts?.income ?? 0} transactions</span>
        </div>

        <div className="stat-card stat-card-expense">
          <div className="stat-card-top">
            <span className="stat-card-icon">
              <span className="material-symbols-outlined" aria-hidden="true">receipt_long</span>
            </span>
            <span className="stat-label">Total Expenses</span>
            {Number.isFinite(summary.trends?.total_expenses) && totalSpending > 0 && (
              <div className="stat-card-trend">
                <TrendBadge percent={summary.trends.total_expenses} />
                <span className="stat-card-trend-sub">vs last month</span>
              </div>
            )}
          </div>
          <span className="stat-value">{formatCurrency(totalSpending)}</span>
          <span className="stat-card-count">{summary.transaction_counts?.expenses ?? 0} transactions</span>
        </div>

        <div className="stat-card stat-card-goals">
          <div className="stat-card-top">
            <span className="stat-card-icon">
              <span className="material-symbols-outlined" aria-hidden="true">savings</span>
            </span>
            <span className="stat-label">Saved to Goals</span>
            {Number.isFinite(summary.trends?.saved_to_goals) && summary.saved_to_goals > 0 && (
              <div className="stat-card-trend">
                <TrendBadge percent={summary.trends.saved_to_goals} />
                <span className="stat-card-trend-sub">vs last month</span>
              </div>
            )}
          </div>
          <span className="stat-value">
            {formatCurrency(typeof summary.saved_to_goals === "number" ? summary.saved_to_goals : 0)}
          </span>
          <span className="stat-card-count">{summary.transaction_counts?.saved_to_goals ?? 0} transactions</span>
        </div>

        <div className="stat-card stat-card-remaining">
          <div className="stat-card-top">
            <span className="stat-card-icon">
              <span className="material-symbols-outlined" aria-hidden="true">account_balance_wallet</span>
            </span>
            <span className="stat-label">Available Balance</span>
          </div>
          <span className="stat-value">{formatCurrency(summary.closing_balance)}</span>
          {/* Available Balance = money carried over from earlier months
              plus what is left this month after spending and saving */}
          <span className="stat-card-count">
            From previous months: {formatCurrency(summary.opening_balance)}
          </span>
          {/* After "Keep it as balance" or "Remind me tomorrow", this
              brings the leftover reminder back */}
          {selectedMonth === getCurrentMonthStr() &&
            (summary.carried_over_balance || 0) >= 1 &&
            !leftoverReminderActive(user.user_id, selectedMonth, summary.carried_over_balance) && (
            <button
              type="button"
              className="stat-card-action"
              onClick={() => {
                clearLeftoverReminder(user.user_id, selectedMonth);
                setLeftoverVersion((version) => Math.floor(version) + 1);
                window.scrollTo({ top: 0, behavior: "smooth" });
              }}
            >
              <span className="material-symbols-outlined" aria-hidden="true">savings</span>
              Move to a savings goal
            </button>
          )}
          {summary.remaining !== 0 && (
            <span className="stat-card-count">
              This month: {summary.remaining > 0 ? "+" : "-"}{formatCurrency(Math.abs(summary.remaining))}
              {" "}(income left after spending and savings)
            </span>
          )}
        </div>

      </div>

      {summary.closing_balance < 0 && (

        <p className="section-description dashboard-notice dashboard-notice-warning">
          ⚠️ Your available balance is negative by{" "}
          {formatCurrency(Math.abs(summary.closing_balance))}
          {summary.goal_contributions > 0 ? (
            <>
              {" "}- this includes {formatCurrency(summary.goal_contributions)}{" "}
              moved into savings goals this month.
            </>
          ) : "."}
        </p>

      )}


      <div className="dashboard-grid-row">

        <div className="card">

          <h3>
            <span className="section-icon-badge section-icon-badge-accent">
              <span className="material-symbols-outlined" aria-hidden="true">calendar_month</span>
            </span>
            Monthly Calendar
          </h3>

          {monthExpensesLoading && monthExpenses.length === 0 ? (

            <p className="section-description">Loading...</p>

          ) : (

            <ExpenseCalendar
              monthStr={selectedMonth}
              expenses={monthExpenses}
              selectedDate={selectedDate}
              onSelectDate={setSelectedDate}
              todayStr={todayStr()}
            />

          )}

        </div>

        <div className="card">

          <div className="day-panel-header">

            <h3 className="day-panel-title">
              {new Date(`${selectedDate}T00:00:00`).toLocaleDateString(undefined, {
                day: "numeric", month: "long", year: "numeric"
              })}
              {selectedDate === todayStr() && <span className="day-panel-today-badge">Today</span>}
            </h3>

          </div>

          <div className="day-panel-total-box">

              <span className="day-panel-total-icon">
                <span className="material-symbols-outlined" aria-hidden="true">payments</span>
              </span>

            <div>
              <p className="day-panel-total-label">Total Expenses</p>
              <p className="day-panel-total-value">{formatCurrency(dayTotal)}</p>
              <p className="day-panel-total-count">
                {dayExpenses.length} transaction{dayExpenses.length === 1 ? "" : "s"}
                {daySavingsFundedTotal > 0 && (
                  <> · 🪙 {formatCurrency(daySavingsFundedTotal)} paid from savings</>
                )}
              </p>
            </div>

          </div>

          {dayExpenses.length === 0 && (

            <div className="dashboard-empty-state day-panel-empty-state">
              <span className="dashboard-empty-icon"><span className="material-symbols-outlined" aria-hidden="true">event_busy</span></span>
              <p>No expenses logged for this day.</p>
            </div>

          )}

          {Object.keys(dayCategoryTotals).length > 0 && (

            <div className="day-panel-categories-row">

              {Object.entries(dayCategoryTotals).map(([category, amount]) => {

                const meta = getCategoryMeta(category);

                return (

                  <div className="day-panel-category-chip" key={category}>
                    <CategoryIcon category={category} size={36} />
                    <span className="day-panel-category-amount">{formatCurrency(amount)}</span>
                    <span className="day-panel-category-label">{meta.label}</span>
                  </div>

                );

              })}

            </div>

          )}

          <button
            type="button"
            className="predict-button day-panel-add-button"
            onClick={() => openAddModal(selectedDate)}
          >
            + Add Expense for This Date
          </button>

          <Link to={`/expenses?month=${selectedMonth}`} className="card-wide-button">
            View All Transactions
          </Link>

        </div>

      </div>


      <div className="dashboard-grid-row-3">

        <div className="card">

          <div className="trend-chart-card-header">
              <h3>
                <span className="section-icon-badge section-icon-badge-accent">
                  <span className="material-symbols-outlined" aria-hidden="true">analytics</span>
                </span>
                Monthly Cash Flow
              </h3>
            <select
              className="trend-months-select"
              value={trendMonths}
              onChange={(event) => setTrendMonths(Number(event.target.value))}
              aria-label="Chart range"
            >
              <option value={3}>Last 3 Months</option>
              <option value={6}>Last 6 Months</option>
              <option value={12}>Last 12 Months</option>
            </select>
          </div>

          <p className="section-description cash-flow-description">
            How much money came in (income) and went out (spending) each month.
          </p>
          <IncomeExpensesChart monthlySummary={trendMonthlySummary} compact />

        </div>

        <div className="card">

          <div className="category-donut-header">
              <h3>
                <span className="section-icon-badge section-icon-badge-accent">
                  <span className="material-symbols-outlined" aria-hidden="true">pie_chart</span>
                </span>
                Top Spending Categories
              </h3>
            <div className="category-donut-header-controls">
              <select
                className="simple-select"
                value={donutRange}
                onChange={(event) => setDonutRange(event.target.value)}
              >
                <option value="this">This Month</option>
                <option value="last">Last Month</option>
              </select>
            </div>
          </div>

          {topCategoryLoading ? (

            <p className="section-description">Loading...</p>

          ) : topCategoryEntries.length === 0 ? (

            <p className="section-description">No expenses logged for this period.</p>

          ) : (

            <>

              <ul className="category-bar-list">

                {topCategoryEntries.map(([category, amount]) => {

                  const meta = getCategoryMeta(category);
                  const share = topCategoryTotal > 0 ? amount / topCategoryTotal : 0;

                  return (

                    <li className="category-bar-row" key={category}>
                      <span className="category-bar-icon" style={{ background: meta.color }} />
                      <span className="category-bar-label">{meta.label}</span>
                      <span className="category-bar-percent">{formatPercent1(share)}</span>
                      <div className="probability-bar-track category-bar-track">
                        <div
                          className="probability-bar-fill"
                          style={{ width: `${share * 100}%`, background: meta.color }}
                        />
                      </div>
                      <span className="category-bar-amount">{formatCurrency(amount)}</span>
                    </li>

                  );

                })}

              </ul>

              <Link to="/expenses" className="card-wide-button">
                View All Categories
              </Link>

            </>

          )}

        </div>

        <div className="card">

          <div className="card-header-row">
            <h3><span className="section-icon-badge section-icon-badge-accent"><span className="material-symbols-outlined" aria-hidden="true">analytics</span></span>Spending Behaviour</h3>
            {summary.ai_insight && (
              <Link to="/ai-analysis" className="card-header-link">View Analysis</Link>
            )}
          </div>

          {summary.ai_insight ? (

            <>

              <div className={`behaviour-banner behaviour-banner-row ${behaviourMeta.className}`}>

                <span className="behaviour-banner-icon">
                  <span className="material-symbols-outlined" aria-hidden="true">{behaviourMeta.face}</span>
                </span>

                <div className="behaviour-banner-text">
                  <p className="behaviour-banner-title">{behaviour}</p>
                  <p className="behaviour-banner-caption">{BEHAVIOUR_SHORT_CAPTIONS[behaviour]}</p>
                </div>

                {/* How sure the model is, on the right */}
                {typeof summary.ai_insight[`${behaviour}_probability`] === "number" && (
                  <div className="behaviour-banner-confidence">
                    <span className="behaviour-banner-confidence-value">
                      {formatPercent1(summary.ai_insight[`${behaviour}_probability`])}
                    </span>
                    <span className="behaviour-banner-confidence-label">Confidence</span>
                  </div>
                )}

              </div>

              {summary.ai_top_shap_feature && (
                <div className="ai-main-factor-box">
                  <span className="ai-main-factor-icon"><span className="material-symbols-outlined" aria-hidden="true">lightbulb</span></span>
                  <div>
                    <p className="ai-main-factor-title">
                      Main factor: {featureDisplayName(summary.ai_top_shap_feature)}
                    </p>
                    <p className="ai-main-factor-sub">
                      {FEATURE_MAIN_FACTOR_CAPTIONS[summary.ai_top_shap_feature]}
                    </p>
                  </div>
                </div>
              )}


              <p className="ai-card-meta">
                Analysed for {monthLabel}
              </p>

            </>

          ) : (

            <div className="dashboard-empty-state">
              <span className="dashboard-empty-icon"><span className="material-symbols-outlined" aria-hidden="true">analytics</span></span>
              <p>No analysis yet. Add enough data to see your spending behaviour.</p>
              <Link to="/ai-analysis" className="predict-button dashboard-link-button">
                Analyse My Spending
              </Link>
            </div>

          )}

        </div>

      </div>


      <ProgressSection userId={user.user_id} />


      <div className="dashboard-grid-row">
        <BudgetProgressCard budgetData={budgetData} />
        <SavingsGoalsCard goals={savingsGoals} />
      </div>


      {modalState && (

        <AddExpenseModal
          userId={user.user_id}
          initialType={modalState.type || "Expense"}
          initialDate={modalState.date}
          savingsGoals={savingsGoals}
          onClose={() => setModalState(null)}
          onSaved={(info) => {

            reloadAfterExpenseChange();
            setModalState(null);

            if (
              info &&
              info.type === "Expense" &&
              !info.isEditing &&
              info.month === selectedMonth &&
              budgetNudgeKind === "none" &&
              !showBudgetNudge &&
              !expenseBudgetTipShown[selectedMonth]
            ) {
              setExpenseBudgetTipMonth(selectedMonth);
              markExpenseBudgetTipShown(selectedMonth);
            }

          }}
        />

      )}

    </div>

  );

}

export default Dashboard;
