export const CATEGORY_META = {
  Rent: { label: "Rent", icon: "🏠" },
  Groceries: { label: "Groceries", icon: "🛒" },
  Transport: { label: "Transport", icon: "🚗" },
  Utilities: { label: "Utilities", icon: "💡" },
  Eating_Out: { label: "Eating Out", icon: "🍜" },
  Entertainment: { label: "Entertainment", icon: "🎮" },
  // Same icons as the default expense categories (database.py)
  Healthcare: { label: "Healthcare", icon: "🏥" },
  Education: { label: "Education", icon: "🎓" },
  Insurance: { label: "Insurance", icon: "🛡️" },
  Loan_Repayment: { label: "Loan Repayment", icon: "🏦" },
  Miscellaneous: { label: "Other Spending", icon: "🛍️" }
};

// Savings_Rate is the savings the user can afford (the planned savings, capped at what is left
// after spending) divided by income.
const FEATURE_DISPLAY_NAMES = {
  Savings_Rate: "Savings Rate",
  Expense_Ratio_All: "Total Spending (share of income)",
  Essential_Spending_Ratio_All: "Spending on Needs (share of income)"
};

export const featureDisplayName = (feature) =>
  FEATURE_DISPLAY_NAMES[feature] || feature.replace(/_/g, " ");

export const BEHAVIOUR_META = {
  Healthy: { icon: "sentiment_satisfied", className: "badge-healthy" },
  Moderate: { icon: "sentiment_neutral", className: "badge-moderate" },
  Unhealthy: { icon: "sentiment_dissatisfied", className: "badge-unhealthy" }
};

export const formatCurrency = (amount) =>
  `RM${Number(amount).toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  })}`;

export const formatPercent = (ratio) =>
  `${(ratio * 100).toFixed(2)}%`;

export const formatPercent1 = (ratio) =>
  `${(ratio * 100).toFixed(1)}%`;

const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December"
];

export const formatMonthLabel = (monthStr) => {

  // Quick Analysis results are saved without a month
  if (!monthStr) return "";

  const [year, month] = monthStr.split("-").map(Number);

  return `${MONTH_NAMES[month - 1]} ${year}`;

};

export const formatFullDate = (isoString) => {

  if (!isoString) return "";

  const date = new Date(isoString);

  if (Number.isNaN(date.getTime())) return "";

  return `${date.getDate()} ${MONTH_NAMES[date.getMonth()]} ${date.getFullYear()}`;

};

// Includes the time, not just the date - distinguishes same-day runs (e.g. re-analysing a month
// twice in one afternoon) from each other, which the date alone can't.
export const formatFullDateTime = (isoString) => {

  if (!isoString) return "";

  const date = new Date(isoString);

  if (Number.isNaN(date.getTime())) return "";

  const time = date.toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit"
  });

  return `${formatFullDate(isoString)}, ${time}`;

};


// This month and next month as YYYY-MM, for "Apply this plan to:" (PlanMonthPicker).
const toMonthKey = (date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;

export const planMonthOptions = () => {
  const now = new Date();
  return {
    thisMonth: toMonthKey(now),
    nextMonth: toMonthKey(new Date(now.getFullYear(), now.getMonth() + 1, 1))
  };
};


// The plan preview skips the stability check, so it is shorter (Quick Analysis, and a saved Quick
// Analysis in Financial History).
export const PLAN_STAGES = [
  "Applying the suggested amounts…",
  "Calculating your new spending ratios…",
  "Running the spending behaviour model…",
  "Comparing with your current result…"
];
export const PLAN_EXPECTED_SECONDS = 5;
