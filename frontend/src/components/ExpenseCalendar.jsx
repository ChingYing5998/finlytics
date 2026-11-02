import { formatMonthLabel } from "../pages/aiAnalysisShared";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

const daysInMonth = (year, month) => new Date(year, month, 0).getDate();

// Monday = 0 ... Sunday = 6, to match the Mon-first weekday header.
const mondayIndex = (jsDay) => (jsDay + 6) % 7;

const pad2 = (n) => String(n).padStart(2, "0");

const formatCurrency = (amount) =>
  `RM${Number(amount).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;


// How much of one expense came out of this month's income vs money
// already saved in a goal - mirrors split_expense_by_funding_source
// in backend/database.py, so a day's total matches what the rest of
// the dashboard calls "spending" for that day.
const splitFunding = (expense) => {

  const amount = expense.amount;

  if (expense.funded_by_goal_id) {

    const funded = expense.funded_amount != null ? expense.funded_amount : amount;
    const incomeFunded = Math.max(amount - funded, 0);

    return incomeFunded;

  }

  return amount;

};


// Classifies each day's total spend into a flat amount tier, shown as
// a small coloured dot next to the day's RM figure:
//   "none"   - no expenses logged
//   "green"  - under RM300
//   "orange" - RM300 up to and including RM1,000
//   "red"    - over RM1,000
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


// Short form for a phone-width calendar, where "RM1,100" can't fit a
// day cell: thousands as "k" (46, 270, 1.1k, 12k), shown after a
// smaller "RM".
function formatShortAmount(amount) {

  if (amount >= 10000) return `${Math.round(amount / 1000)}k`;
  if (amount >= 1000) return `${(amount / 1000).toFixed(1).replace(/\.0$/, "")}k`;

  return `${Math.round(amount)}`;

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
          const isSelected = cell.dateStr === selectedDate;
          const isToday = cell.dateStr === todayStr;

          return (

            <button
              type="button"
              key={cell.key}
              className={`calendar-day ${isSelected ? "calendar-day-selected" : ""} ${isToday ? "calendar-day-today" : ""}`}
              onClick={() => onSelectDate(cell.dateStr)}
            >
              <span className="calendar-day-number">{cell.label}</span>
              <span className={`calendar-day-amount-row ${!info || info.tier === "none" ? "calendar-day-amount-zero" : ""}`}>
                {info && info.tier !== "none" && (
                  <span className={`calendar-day-dot calendar-day-dot-${info.tier}`} />
                )}
                <span className="calendar-day-amount calendar-day-amount-full">{formatCurrency(info?.total || 0)}</span>
                <span className={`calendar-day-amount calendar-day-amount-short calendar-day-amount-${info?.tier || "none"}`}>
                  <span className="calendar-day-amount-currency">RM</span>{formatShortAmount(info?.total || 0)}
                </span>
              </span>
            </button>

          );

        })}

      </div>

      <div className="calendar-legend-row">
        <span className="calendar-legend-item"><span className="calendar-legend-dot calendar-legend-dot-gray" /> No expenses</span>
        <span className="calendar-legend-item"><span className="calendar-legend-dot calendar-legend-dot-green" /> &lt; RM300</span>
        <span className="calendar-legend-item"><span className="calendar-legend-dot calendar-legend-dot-orange" /> RM300 - RM1,000</span>
        <span className="calendar-legend-item"><span className="calendar-legend-dot calendar-legend-dot-red" /> &gt; RM1,000</span>
      </div>

    </div>

  );

}

export default ExpenseCalendar;
