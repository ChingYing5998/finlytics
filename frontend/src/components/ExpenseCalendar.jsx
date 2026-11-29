import { formatMonthLabel } from "../pages/aiAnalysisShared";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

const daysInMonth = (year, month) => new Date(year, month, 0).getDate();

// Monday = 0 ... Sunday = 6, to match the Mon-first weekday header.
const mondayIndex = (jsDay) => (jsDay + 6) % 7;

const pad2 = (n) => String(n).padStart(2, "0");

const formatCurrency = (amount) =>
  `RM${Number(amount).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

// How much of one expense came out of this month's income vs money already saved in a goal.
const splitFunding = (expense) => {
  const amount = expense.amount;

  if (expense.funded_by_goal_id) {
    const funded = expense.funded_amount != null ? expense.funded_amount : amount;
    const incomeFunded = Math.max(amount - funded, 0);

    return incomeFunded;
  }

  return amount;
};

// Classifies each day's total spend into a flat amount tier, shown as a small coloured dot under the
// date (the amount itself shows on hover and in the day panel); "none" days have no dot.
function getDayTotals(monthStr, expenses) {
  const byDate = {};

  expenses.forEach((expense) => {
    if (!byDate[expense.expense_date]) byDate[expense.expense_date] = [];
    byDate[expense.expense_date].push(expense);
  });

  const totals = {};

  Object.entries(byDate).forEach(([date, dayExpenses]) => {
    const total = dayExpenses.reduce((sum, e) => sum + splitFunding(e), 0);
    const tier = total <= 0 ? "none" : total < 300 ? "green" : total <= 1000 ? "orange" : "red";
    totals[date] = { total, count: dayExpenses.length, tier };
  });

  return totals;
}

function ExpenseCalendar({ monthStr, expenses, selectedDate, onSelectDate, todayStr }) {
  const [year, month] = monthStr.split("-").map(Number);
  const totalDays = daysInMonth(year, month);
  const firstWeekday = mondayIndex(new Date(year, month - 1, 1).getDay());
  const dayTotals = getDayTotals(monthStr, expenses);
  const prevMonthDays = daysInMonth(month === 1 ? year - 1 : year, month === 1 ? 12 : month - 1);
  const cells = [];

  for (let i = 0; i < firstWeekday; i++) {
    cells.push({ label: prevMonthDays - firstWeekday + i + 1, muted: true, key: `lead-${i}` });
  }

  for (let day = 1; day <= totalDays; day++) {
    const dateStr = `${monthStr}-${pad2(day)}`;
    cells.push({ label: day, muted: false, key: dateStr, dateStr });
  }

  let trailDay = 1;
  while (cells.length % 7 !== 0) {
    cells.push({ label: trailDay, muted: true, key: `trail-${trailDay}` });
    trailDay += 1;
  }

  return (
    <div className="calendar-layout">
      <div className="calendar-head-row">
        <h3 className="calendar-month-title">{formatMonthLabel(monthStr)}</h3>
      </div>
      <div className="calendar-weekdays">
        {WEEKDAYS.map((label) => (
          <span key={label} className="calendar-weekday">{label}</span>
        ))}
      </div>
      <div className="calendar-grid">
        {cells.map((cell) => {
          if (cell.muted) {
            return <span key={cell.key} className="calendar-day calendar-day-muted">{cell.label}</span>;
          }

          const info = dayTotals[cell.dateStr];
          const hasSpending = Boolean(info) && info.tier !== "none";
          const isSelected = cell.dateStr === selectedDate;
          const isToday = cell.dateStr === todayStr;

          return (
            <button
              type="button"
              key={cell.key}
              className={`calendar-day ${isSelected ? "calendar-day-selected" : ""} ${isToday ? "calendar-day-today" : ""}`}
              onClick={() => onSelectDate(cell.dateStr)}
              aria-label={`${cell.label} ${formatMonthLabel(monthStr)}${isToday ? ", today" : ""}: ${hasSpending ? `${formatCurrency(info.total)} spent` : "no spending"}`}
            >
              <span className="calendar-day-number">{cell.label}</span>
              {/* A dot shows the spending level; the amount appears on hover and in the day panel */}
              {hasSpending && <span className={`calendar-day-dot calendar-day-dot-${info.tier}`} />}
              <span className="calendar-day-tip" aria-hidden="true">
                {isToday ? "Today · " : ""}{hasSpending ? `${formatCurrency(info.total)} spent` : "No spending"}
              </span>
            </button>
          );
        })}
      </div>
      <div className="calendar-legend-row">
        <span className="calendar-legend-item"><span className="calendar-legend-today">{Number(todayStr?.slice(8, 10)) || ""}</span> Today</span>
        <span className="calendar-legend-item"><span className="calendar-legend-dot calendar-legend-dot-green" /> &lt; RM300</span>
        <span className="calendar-legend-item"><span className="calendar-legend-dot calendar-legend-dot-orange" /> RM300 - RM1,000</span>
        <span className="calendar-legend-item"><span className="calendar-legend-dot calendar-legend-dot-red" /> &gt; RM1,000</span>
      </div>
    </div>
  );
}

export default ExpenseCalendar;
