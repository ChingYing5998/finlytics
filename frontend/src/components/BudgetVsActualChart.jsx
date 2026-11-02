import { useState } from "react";

const displayName = (name) => (name === "Eating_Out" ? "Eating Out" : name);

const shortLabel = (name) => {
  const label = displayName(name);
  return label.length > 8 ? `${label.slice(0, 7)}…` : label;
};

const formatCurrency = (amount) =>
  `RM${Number(amount).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;


// Hover (desktop) / tap (touch) tooltip per bar, matching the pattern
// IncomeExpensesChart already uses - the native title attribute this
// replaced only shows on desktop hover (after a delay, styled by the
// browser) and never responds to touch at all.
function BudgetVsActualChart({ rows }) {

  const [activeBar, setActiveBar] = useState(null);

  const chartRows = rows.filter((row) => row.budget_amount > 0 || row.actual_amount > 0);

  if (chartRows.length === 0) {
    return <p className="section-description">No budgets or spending to compare yet.</p>;
  }

  const maxValue = Math.max(1, ...chartRows.flatMap((row) => [row.budget_amount, row.actual_amount]));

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

      <div className="budget-bar-chart" onClick={() => setActiveBar(null)}>

        {chartRows.map((row) => {

          const budgetKey = `${row.category}-budget`;
          const actualKey = `${row.category}-actual`;
          const categoryLabel = displayName(row.category);

          return (

            <div className="budget-bar-group" key={row.category}>

              <div className="budget-bar-pair">

                <div
                  className="budget-bar-wrap"
                  onMouseEnter={() => setActiveBar(budgetKey)}
                  onMouseLeave={() => setActiveBar((current) => (current === budgetKey ? null : current))}
                  onClick={(event) => selectBar(event, budgetKey)}
                >

                  <div
                    className="budget-bar budget-bar-budget"
                    style={{ height: `${(row.budget_amount / maxValue) * 100}%` }}
                  />

                  {activeBar === budgetKey && (
                    <div className="trend-bar-tooltip">
                      <p className="trend-bar-tooltip-month">{categoryLabel}</p>
                      <p className="trend-bar-tooltip-line"><span className="trend-legend-dot trend-legend-dot-income" /> Budget</p>
                      <p className="trend-bar-tooltip-value">{formatCurrency(row.budget_amount)}</p>
                    </div>
                  )}

                </div>

                <div
                  className="budget-bar-wrap"
                  onMouseEnter={() => setActiveBar(actualKey)}
                  onMouseLeave={() => setActiveBar((current) => (current === actualKey ? null : current))}
                  onClick={(event) => selectBar(event, actualKey)}
                >

                  <div
                    className="budget-bar budget-bar-actual"
                    style={{ height: `${(row.actual_amount / maxValue) * 100}%` }}
                  />

                  {activeBar === actualKey && (
                    <div className="trend-bar-tooltip">
                      <p className="trend-bar-tooltip-month">{categoryLabel}</p>
                      <p className="trend-bar-tooltip-line"><span className="trend-legend-dot trend-legend-dot-expense" /> Actual</p>
                      <p className="trend-bar-tooltip-value">{formatCurrency(row.actual_amount)}</p>
                    </div>
                  )}

                </div>

              </div>

              <span className="budget-bar-label">{shortLabel(row.category)}</span>

            </div>

          );

        })}

      </div>

      <div className="trend-chart-legend">
        <span><span className="trend-legend-dot trend-legend-dot-income" /> Budget</span>
        <span><span className="trend-legend-dot trend-legend-dot-expense" /> Actual</span>
      </div>

    </>

  );

}

export default BudgetVsActualChart;
