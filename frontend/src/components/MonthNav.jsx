import { useRef } from "react";

import { formatMonthLabel } from "../pages/aiAnalysisShared";

// Date/toISOString converts to UTC, which can land on the wrong
// side of a month boundary in any timezone ahead or behind UTC.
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


// Reused on Dashboard, AI Analysis and Financial History - all three
// operate on actual past transactions, so (unlike Budgets, which
// lets you plan a future month ahead) they're capped at the current
// month by default.
function MonthNav({ month, onChange, max = getCurrentMonthStr() }) {

  const pickerRef = useRef(null);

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

        <button
          type="button"
          className="month-nav-label"
          onClick={() => {
            if (pickerRef.current?.showPicker) {
              pickerRef.current.showPicker();
            } else {
              pickerRef.current?.focus();
            }
          }}
          aria-label="Choose a month"
        >
          {formatMonthLabel(month)}
        </button>

        <input
          ref={pickerRef}
          type="month"
          className="month-nav-hidden-input"
          value={month}
          max={max}
          onChange={(event) => event.target.value && onChange(event.target.value)}
          tabIndex={-1}
          aria-hidden="true"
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

      {month !== max && (
        <button
          type="button"
          className="month-nav-today"
          onClick={() => onChange(max)}
        >
          Today
        </button>
      )}

    </div>

  );

}

export default MonthNav;
