import { Link } from "react-router-dom";

import { getCategoryMeta } from "./CategoryDonutCard";

// Spending Insights on the Dashboard: a few plain sentences worked out from the month's numbers
// (top categories, the biggest changes against last month and a daily spending allowance), so
// users get more detail than the totals alone.

const formatCurrency = (amount) =>
  `RM${Number(amount).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const formatMonth = (monthStr) => {
  const [year, month] = monthStr.split("-").map(Number);
  return new Date(year, month - 1, 1).toLocaleDateString("en-MY", { month: "long", year: "numeric" });
};

const joinList = (items) => (items.length > 1
  ? `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`
  : items[0]);

// A change only counts when it is at least RM20 and 10%, so small ups and downs are left out.
const MIN_CHANGE_RM = 20;
const MIN_CHANGE_SHARE = 0.1;

function SpendingInsightsCard({ summary, selectedMonth, isCurrentMonth }) {
  const current = summary.category_totals || {};
  const previous = summary.previous_category_totals || {};
  const label = (category) => getCategoryMeta(category).label;
  const insights = [];

  // 1. Where most of the money went
  const entries = Object.entries(current).filter(([, amount]) => amount > 0).sort((a, b) => b[1] - a[1]);
  const total = entries.reduce((sum, [, amount]) => sum + amount, 0);

  if (entries.length > 0) {
    const top = entries.slice(0, 3).map(([category, amount]) => `${label(category)} (${Math.round((amount / total) * 100)}%)`);
    insights.push({
      icon: "pie_chart",
      tone: "accent",
      text: <>Your top spending {entries.length === 1 ? "category is" : "categories are"} <strong>{joinList(top)}</strong>.</>
    });
  }

  // 2. Biggest increase and biggest decrease against last month
  const hasPrevious = Object.values(previous).some((amount) => amount > 0);
  const previousMonthLabel = summary.previous_month ? formatMonth(summary.previous_month) : "last month";

  if (entries.length > 0 && hasPrevious) {
    const changes = [...new Set([...Object.keys(current), ...Object.keys(previous)])]
      .map((category) => {
        const now = current[category] || 0;
        const before = previous[category] || 0;
        return { category, now, before, diff: now - before };
      })
      .filter((item) => item.before > 0
        && Math.abs(item.diff) >= MIN_CHANGE_RM
        && Math.abs(item.diff) / item.before >= MIN_CHANGE_SHARE);

    const increase = [...changes].sort((a, b) => b.diff - a.diff).find((item) => item.diff > 0);
    const decrease = [...changes].sort((a, b) => a.diff - b.diff).find((item) => item.diff < 0);

    if (increase) {
      insights.push({
        icon: "trending_up",
        tone: "danger",
        text: <><strong>{label(increase.category)}</strong> is up {Math.round((increase.diff / increase.before) * 100)}% ({formatCurrency(increase.diff)} more) compared with {previousMonthLabel}.</>
      });
    }

    if (decrease) {
      insights.push({
        icon: "trending_down",
        tone: "success",
        text: <><strong>{label(decrease.category)}</strong> is down {Math.round((-decrease.diff / decrease.before) * 100)}% ({formatCurrency(-decrease.diff)} less) compared with {previousMonthLabel}.</>
      });
    }

    if (!increase && !decrease) {
      insights.push({
        icon: "check_circle",
        tone: "accent",
        text: <>Your spending in each category is similar to {previousMonthLabel}.</>
      });
    }
  }

  // 3. How much can still be spent each day this month (income minus the savings target)
  if (isCurrentMonth && summary.income > 0) {
    const today = new Date();
    const daysInMonth = new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate();
    const daysLeft = daysInMonth - today.getDate() + 1;
    const left = summary.income - (summary.desired_savings || 0) - (summary.total_expenses || 0);

    insights.push(left > 0
      ? {
        icon: "calendar_month",
        tone: "success",
        text: <>To stay within your income{summary.desired_savings > 0 ? " and savings target" : ""}, you can spend about <strong>{formatCurrency(left / daysLeft)} a day</strong> for the remaining {daysLeft} day{daysLeft === 1 ? "" : "s"} of the month.</>
      }
      : {
        icon: "warning",
        tone: "danger",
        text: <>You have spent <strong>{formatCurrency(-left)} more</strong> than your income{summary.desired_savings > 0 ? " after your savings target" : ""} this month.</>
      });
  }

  return (
    <div className="card spending-insights-card">
      <div className="card-header-row">
        <h3>
          <span className="section-icon-badge section-icon-badge-accent">
            <span className="material-symbols-outlined" aria-hidden="true">lightbulb</span>
          </span>
          Spending Insights
        </h3>
        <Link to={`/expenses?month=${selectedMonth}`} className="card-header-link">View Expenses</Link>
      </div>
      {insights.length === 0 ? (
        <p className="section-description">Add some expenses for {formatMonth(selectedMonth)} to see insights here.</p>
      ) : (
        <ul className="spending-insights-list">
          {insights.map((item, index) => (
            <li key={index} className={`spending-insight spending-insight-${item.tone}`}>
              <span className="material-symbols-outlined" aria-hidden="true">{item.icon}</span>
              <span>{item.text}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default SpendingInsightsCard;
