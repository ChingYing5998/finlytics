import { useState } from "react";
import { Link } from "react-router-dom";

export const CATEGORY_META = {
  Rent: { label: "Rent", icon: "🏠", color: "var(--cat-1)" },
  Groceries: { label: "Groceries", icon: "🛒", color: "var(--cat-2)" },
  Transport: { label: "Transport", icon: "🚗", color: "var(--cat-3)" },
  Utilities: { label: "Utilities", icon: "💡", color: "var(--cat-4)" },
  Eating_Out: { label: "Eating Out", icon: "🍜", color: "var(--cat-5)" },
  Entertainment: { label: "Entertainment", icon: "🎮", color: "var(--cat-6)" },
  Healthcare: { label: "Healthcare", icon: "🏥", color: "var(--cat-7)" },
  Education: { label: "Education", icon: "🎓", color: "var(--cat-8)" },
  Others: { label: "Others", icon: "📦", color: "var(--cat-other)" }
};

export const getCategoryMeta = (category) =>
  CATEGORY_META[category] || { label: category, icon: "📦", color: "var(--cat-other)" };

// Material Symbols icon for each category in the donut legend (any
// name used here must also be listed in index.html's icon_names).
const CATEGORY_SYMBOLS = {
  Rent: "home",
  Groceries: "shopping_cart",
  Transport: "directions_bus",
  Utilities: "bolt",
  Eating_Out: "restaurant",
  Entertainment: "sports_esports",
  Healthcare: "medical_services",
  Education: "school",
  Insurance: "shield",
  Loan_Repayment: "account_balance",
  Transfer: "swap_horiz"
};

const categorySymbol = (category) => CATEGORY_SYMBOLS[category] || "more_horiz";

// Mirrors split_expense_by_funding_source in backend/database.py - how
// much of one expense came out of this month's income vs money already
// saved in a goal. Only the income-funded portion counts as "spending"
// here (same convention used by the stat cards and the calendar), with
// the savings-funded portion broken out separately where needed.
export const splitFundingSource = (expense) => {

  const amount = expense.amount;

  if (expense.funded_by_goal_id) {

    const funded = expense.funded_amount != null ? expense.funded_amount : amount;
    const savingsFunded = Math.min(funded, amount);
    const incomeFunded = Math.max(amount - funded, 0);

    return { incomeFunded, savingsFunded };

  }

  return { incomeFunded: amount, savingsFunded: 0 };

};

const SEGMENT_GAP = 2;

const formatPercent1 = (ratio) =>
  `${(ratio * 100).toFixed(1)}%`;


// Category breakdown donut with a This Month/Last Month toggle, shared
// by Dashboard ("Top Spending Categories") and Expenses ("Spending by
// Category") so both stay in sync with the same income-funded-only
// convention instead of drifting into two slightly different charts.
// `decimals` defaults to whole RM (Dashboard's convention); Expenses
// passes 2 to match its own 2-decimal transaction table.
function CategoryDonutCard({
  title = "Spending by Category",
  icon = <span className="material-symbols-outlined" aria-hidden="true">pie_chart</span>,
  headerLink,
  monthExpenses,
  prevMonthExpenses,
  prevMonthLoading,
  donutRange,
  onDonutRangeChange,
  decimals = 0
}) {

  const formatCurrency = (amount) =>
    `RM${Number(amount).toLocaleString(undefined, {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals
    })}`;

  const sourceExpenses = donutRange === "last" ? (prevMonthExpenses || []) : monthExpenses;

  const categoryTotals = {};

  sourceExpenses.forEach((expense) => {

    const { incomeFunded } = splitFundingSource(expense);

    if (incomeFunded > 0) {
      categoryTotals[expense.category] = (categoryTotals[expense.category] || 0) + incomeFunded;
    }

  });

  const entries = Object.entries(categoryTotals).sort((a, b) => b[1] - a[1]);
  const total = entries.reduce((sum, [, amount]) => sum + amount, 0);

  const loading = donutRange === "last" && prevMonthLoading;

  const [activeCategory, setActiveCategory] = useState(null);

  // SVG ring built from stacked circles (one per category) rather than
  // the old conic-gradient div, so each slice is its own hit target -
  // a tap or hover swaps the center readout from the total to that
  // slice's amount/percent, same "tap to reveal" pattern as the
  // Income vs Expenses trend chart's bars.
  const ringSize = 196;
  const strokeWidth = 24;
  const radius = (ringSize - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;

  const activeEntry = entries.find(([category]) => category === activeCategory);
  const activeMeta = activeEntry ? getCategoryMeta(activeEntry[0]) : null;
  const activeShare = activeEntry && total > 0 ? activeEntry[1] / total : 0;

  return (

    <div className="card">

      <div className="category-donut-header">
        <h3><span className="section-icon-badge section-icon-badge-accent">{icon}</span>{title}</h3>

        <div className="category-donut-header-controls">

          <select
            className="simple-select"
            value={donutRange}
            onChange={(event) => onDonutRangeChange(event.target.value)}
          >
            <option value="this">This Month</option>
            <option value="last">Last Month</option>
          </select>

          {headerLink && (
            <Link to={headerLink.to} className="card-header-link">{headerLink.label}</Link>
          )}

        </div>

      </div>

      {loading ? (

        <p className="section-description">Loading...</p>

      ) : entries.length === 0 ? (

        <p className="section-description">No expenses logged for this period.</p>

      ) : (

        <div className="category-donut-chart-wrap" onClick={() => setActiveCategory(null)}>

          <div className="donut-chart-row">

            <div className="donut-chart">

              <svg
                width={ringSize}
                height={ringSize}
                viewBox={`0 0 ${ringSize} ${ringSize}`}
                role="img"
                aria-label="Spending by category"
                className="donut-chart-svg"
              >
                <g transform={`rotate(-90 ${ringSize / 2} ${ringSize / 2})`}>
                  {entries.reduce((acc, [category, amount]) => {

                    const meta = getCategoryMeta(category);
                    const share = total > 0 ? amount / total : 0;
                    const segmentLength = share * circumference;
                    const isActive = activeCategory === category;
                    // 2px surface gap between slices so neighbouring
                    // colours never touch (a tiny slice keeps at least 1px)
                    const visibleLength = entries.length > 1
                      ? Math.max(segmentLength - SEGMENT_GAP, Math.min(segmentLength, 1))
                      : segmentLength;

                    acc.elements.push(
                      <circle
                        key={category}
                        cx={ringSize / 2}
                        cy={ringSize / 2}
                        r={radius}
                        fill="none"
                        stroke={meta.color}
                        strokeWidth={isActive ? strokeWidth + 4 : strokeWidth}
                        strokeDasharray={`${visibleLength} ${circumference - visibleLength}`}
                        strokeDashoffset={-acc.offset}
                        opacity={activeCategory && !isActive ? 0.45 : 1}
                        tabIndex={0}
                        className="donut-chart-segment"
                        style={{ transition: "opacity 0.15s, stroke-width 0.15s" }}
                        onMouseEnter={() => setActiveCategory(category)}
                        onMouseLeave={() => setActiveCategory((current) => (current === category ? null : current))}
                        onFocus={() => setActiveCategory(category)}
                        onBlur={() => setActiveCategory((current) => (current === category ? null : current))}
                        onClick={(event) => {
                          event.stopPropagation();
                          setActiveCategory(category);
                        }}
                      >
                        <title>{`${meta.label}: ${formatCurrency(amount)} (${formatPercent1(share)})`}</title>
                      </circle>
                    );

                    acc.offset += segmentLength;

                    return acc;

                  }, { elements: [], offset: 0 }).elements}
                </g>
              </svg>

              <div className="donut-chart-hole">
                {activeEntry ? (
                  <>
                    <span className="chart-total-value">{formatCurrency(activeEntry[1])}</span>
                    <span className="chart-total-label">{activeMeta.label} · {formatPercent1(activeShare)}</span>
                  </>
                ) : (
                  <>
                    <span className="chart-total-value">{formatCurrency(total)}</span>
                    <span className="chart-total-label">Total Expenses</span>
                  </>
                )}
              </div>

            </div>

          </div>

          <p className="chart-total-caption">Expenses paid from monthly income</p>

          <ul className="category-donut-legend">

            {entries.map(([category, amount]) => {

              const meta = getCategoryMeta(category);
              const share = total > 0 ? amount / total : 0;

              return (

                <li
                  className={`category-donut-legend-row ${activeCategory === category ? "category-donut-legend-row-active" : ""}`}
                  key={category}
                  tabIndex={0}
                  onMouseEnter={() => setActiveCategory(category)}
                  onMouseLeave={() => setActiveCategory((current) => (current === category ? null : current))}
                  onFocus={() => setActiveCategory(category)}
                  onBlur={() => setActiveCategory((current) => (current === category ? null : current))}
                  onClick={(event) => {
                    event.stopPropagation();
                    setActiveCategory(category);
                  }}
                >
                  <span className="category-donut-legend-icon" style={{ "--category-colour": meta.color }} aria-hidden="true">
                    <span className="material-symbols-outlined">{categorySymbol(category)}</span>
                  </span>
                  <span className="category-donut-legend-label">{meta.label}</span>
                  <span className="category-donut-legend-percent">{formatPercent1(share)}</span>
                  <span className="category-donut-legend-amount">{formatCurrency(amount)}</span>
                </li>

              );

            })}

          </ul>

        </div>

      )}

    </div>

  );

}

export default CategoryDonutCard;
