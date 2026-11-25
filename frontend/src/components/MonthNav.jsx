import CalendarField from "./CalendarField";
import { formatMonthLabel } from "../pages/aiAnalysisShared";

// Date/toISOString converts to UTC, which can land on the wrong side of a month boundary in any
// timezone ahead or behind UTC.
export const getCurrentMonthStr = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
};

export const shiftMonthStr = (monthStr, delta) => {
  const [year, month] = monthStr.split("-").map(Number);
  const totalMonths = year * 12 + (month - 1) + delta;
  const newYear = Math.floor(totalMonths / 12);
  const newMonth = (totalMonths % 12) + 1;

  return `${newYear}-${String(newMonth).padStart(2, "0")}`;
};

// Reused on Dashboard, AI Analysis and Financial History; Budgets allows one month ahead.
function MonthNav({ month, onChange, max = getCurrentMonthStr() }) {
  const today = getCurrentMonthStr();

  return (
    <div className="month-nav">
      <div className="month-nav-pill">
        <button
          type="button"
          className="month-nav-arrow"
          onClick={() => onChange(shiftMonthStr(month, -1))}
          aria-label="Previous month"
        >
          ←
        </button>
        <CalendarField
          type="month"
          value={month}
          max={max}
          onChange={(event) => event.target.value && onChange(event.target.value)}
          renderTrigger={({ onClick, open }) => (
            <button
              type="button"
              className="month-nav-label"
              onClick={onClick}
              aria-label="Choose a month"
              aria-expanded={open}
            >
              {formatMonthLabel(month)}
            </button>
          )}
        />
        <button
          type="button"
          className="month-nav-arrow"
          onClick={() => onChange(shiftMonthStr(month, 1))}
          disabled={month >= max}
          aria-label="Next month"
        >
          →
        </button>
      </div>
      {month !== today && (
        <button
          type="button"
          className="month-nav-today"
          onClick={() => onChange(today)}
        >
          Today
        </button>
      )}
    </div>
  );
}

export default MonthNav;
