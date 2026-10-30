import { useState } from "react";

import { formatCurrency, formatMonthLabel } from "../pages/aiAnalysisShared";


const MONTH_SHORT = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"
];

const shortMonthLabel = (monthStr) => {
  const [, month] = monthStr.split("-").map(Number);
  return MONTH_SHORT[month - 1];
};


// Shared by Dashboard and Financial History - a hover (desktop) /
// tap (touch) tooltip per bar is much easier to read than printing
// every number on the chart itself, and keeps this purely a
// financial trend view (no SHAP/AI content here - that's the AI
// Spending Behaviour card's job).
function IncomeExpensesChart({ monthlySummary, compact = false }) {

  const [activeBar, setActiveBar] = useState(null);

  const hasAnyData = monthlySummary.some(
    (entry) => entry.income > 0 || entry.total_expenses > 0
  );

  if (!hasAnyData) {
    return <p className="section-description">No income or expenses logged yet.</p>;
  }

  const maxValue = Math.max(
    1, ...monthlySummary.flatMap((entry) => [entry.income, entry.total_expenses])
  );

  // Click/tap always shows (never toggles off) so a hover-then-click
  // on desktop can't make the tooltip disappear - it only closes via
  // mouseleave (desktop) or by tapping elsewhere in the chart
  // (touch), which clears it through the chart's own onClick below.
  const selectBar = (event, key) => {
    event.stopPropagation();
    setActiveBar(key);
  };

  return (

    <>

      <div
        className={`trend-bar-chart ${compact ? "trend-bar-chart-sm" : ""}`}
        onClick={() => setActiveBar(null)}
      >

        {monthlySummary.map((entry) => {

          const hasData = entry.income > 0 || entry.total_expenses > 0;
          const monthLabel = formatMonthLabel(entry.month);
          const incomeKey = `${entry.month}-income`;
          const expenseKey = `${entry.month}-expense`;
          const expenseShareOfIncome = entry.income > 0
            ? (entry.total_expenses / entry.income) * 100
            : null;

          return (

            <div className={`trend-bar-group ${hasData ? "" : "trend-bar-group-empty"}`} key={entry.month}>

              {hasData ? (

                <div className="trend-bar-pair">

                  <div
                    className="trend-bar-wrap"
                    onMouseEnter={() => setActiveBar(incomeKey)}
                    onMouseLeave={() => setActiveBar((current) => (current === incomeKey ? null : current))}
                    onClick={(event) => selectBar(event, incomeKey)}
                  >

                    <div
                      className="trend-bar trend-bar-income"
                      style={{ height: `${(entry.income / maxValue) * 100}%` }}
                    />

                    {activeBar === incomeKey && (
                      <div className="trend-bar-tooltip">
                        <p className="trend-bar-tooltip-month">{monthLabel}</p>
                        <p className="trend-bar-tooltip-line"><span className="trend-legend-dot trend-legend-dot-income" /> Income</p>
                        <p className="trend-bar-tooltip-value">{formatCurrency(entry.income)}</p>
                        <p className="trend-bar-tooltip-sub">
                          {entry.income_count ?? 0} transaction{entry.income_count === 1 ? "" : "s"}
                        </p>
                      </div>
                    )}

                  </div>

                  <div
                    className="trend-bar-wrap"
                    onMouseEnter={() => setActiveBar(expenseKey)}
                    onMouseLeave={() => setActiveBar((current) => (current === expenseKey ? null : current))}
                    onClick={(event) => selectBar(event, expenseKey)}
                  >

                    <div
                      className="trend-bar trend-bar-expense"
                      style={{ height: `${(entry.total_expenses / maxValue) * 100}%` }}
                    />

                    {activeBar === expenseKey && (
                      <div className="trend-bar-tooltip">
                        <p className="trend-bar-tooltip-month">{monthLabel}</p>
                        <p className="trend-bar-tooltip-line"><span className="trend-legend-dot trend-legend-dot-expense" /> Expenses</p>
                        <p className="trend-bar-tooltip-value">{formatCurrency(entry.total_expenses)}</p>
                        <p className="trend-bar-tooltip-sub">
                          {entry.expense_count ?? 0} transaction{entry.expense_count === 1 ? "" : "s"}
                        </p>
                        {expenseShareOfIncome !== null && (
                          <p className="trend-bar-tooltip-sub">
                            {expenseShareOfIncome.toFixed(1)}% of income
                          </p>
                        )}
                      </div>
                    )}

                  </div>

                </div>

              ) : (

                <div className="trend-bar-nodata" title={`No data for ${monthLabel}`}>—</div>

              )}

              <span className="trend-bar-label">{shortMonthLabel(entry.month)}</span>

            </div>

          );

        })}

      </div>

      <div className="trend-chart-legend">
        <span><span className="trend-legend-dot trend-legend-dot-income" /> Income</span>
        <span><span className="trend-legend-dot trend-legend-dot-expense" /> Expenses</span>
      </div>

    </>

  );

}

export default IncomeExpensesChart;
