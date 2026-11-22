import { useState } from "react";

import { formatCurrency } from "../pages/aiAnalysisShared";
import { MONEY_PARTS as PARTS, share } from "./moneyParts";


// "Where Your Money Goes": the user's money for the month split into needs, wants, saving and
// what's left over.




// amounts: { income, needs, wants, other, saving } in RM activeKey / onSelect are optional:
// Compare Months uses them so tapping a part (or its legend entry) shows that part's amounts.
export function MoneyBar({ amounts, activeKey = null, onSelect = null }) {

  const { income, needs, wants, other = 0, saving } = amounts;
  const left = Math.max(income - needs - wants - other - saving, 0);
  const values = { needs, wants, other, saving, left };

  // If spending and saving add up to more than income, the bar is scaled to that total instead so
  // it never overflows.
  const total = Math.max(income, needs + wants + other + saving);

  return (

    <div className="money-bar">
      {PARTS.filter((part) => values[part.key] > 0).map((part) => (
        <div
          key={part.key}
          className={`money-bar-seg ${part.className} ${activeKey && activeKey !== part.key ? "money-bar-seg-dim" : ""} ${onSelect ? "money-bar-seg-clickable" : ""}`}
          style={{ width: `${(values[part.key] / total) * 100}%` }}
          title={`${part.label}: ${formatCurrency(values[part.key])} (${share(values[part.key], income)})`}
          onClick={onSelect ? () => onSelect(activeKey === part.key ? null : part.key) : undefined}
        />
      ))}
    </div>

  );

}


export function MoneyLegend({ amounts, showValues = true, activeKey = null, onSelect = null }) {

  const { income, needs, wants, other = 0, saving } = amounts;
  const values = { needs, wants, other, saving, left: Math.max(income - needs - wants - other - saving, 0) };

  return (

    <div className="money-legend">
      {PARTS.filter((part) => values[part.key] > 0).map((part) => (
        <div
          className={`money-legend-item ${onSelect ? "money-legend-item-clickable" : ""} ${activeKey === part.key ? "money-legend-item-active" : ""}`}
          key={part.key}
          onClick={onSelect ? () => onSelect(activeKey === part.key ? null : part.key) : undefined}
          role={onSelect ? "button" : undefined}
          tabIndex={onSelect ? 0 : undefined}
        >
          <i className={part.className} />
          <span className="money-legend-label">{part.label}</span>
          {showValues && (
            <>
              <span className="money-legend-value">{formatCurrency(values[part.key])}</span>
              <span className="money-legend-share">{share(values[part.key], income)}</span>
            </>
          )}
        </div>
      ))}
    </div>

  );

}


const PART_COLOURS = {
  needs: "#2a78d6",
  wants: "#eb6834",
  other: "#6250d6",
  saving: "#1baf7a",
  left: "#b8c2cc"
};

// Donut version of the bar for the AI Analysis page: each part's share of the month's money, with
// the money in shown in the middle.
function MoneyDonut({ amounts, activeKey = null, onSelect = () => {} }) {

  const { income, needs, wants, other = 0, saving } = amounts;
  const values = { needs, wants, other, saving, left: Math.max(income - needs - wants - other - saving, 0) };
  const total = Math.max(income, needs + wants + other + saving);

  // The hole is about 124px wide: a long amount (RM12,345.67) gets a smaller font so it never
  // touches the ring.
  const centreFontSize = (text) => (text.length > 10 ? { fontSize: 14 } : undefined);

  const size = 168;
  const stroke = 22;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const gap = 2;

  // Where each part starts around the ring (sum of the parts before it)
  const segments = PARTS.filter((part) => values[part.key] > 0).reduce((list, part) => {
    const start = list.length ? list[list.length - 1].start + list[list.length - 1].length : 0;
    return [...list, { part, start, length: (values[part.key] / total) * circumference }];
  }, []);

  return (
    <div className="money-donut">
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label="Where your money goes">
        <g transform={`rotate(-90 ${size / 2} ${size / 2})`}>
          {segments.map(({ part, start, length }) => {
            const visible = Math.max(length - gap, 1);
            return (
              <circle
                key={part.key}
                className="money-donut-seg"
                opacity={activeKey && activeKey !== part.key ? 0.3 : 1}
                onClick={() => onSelect(activeKey === part.key ? null : part.key)}
                cx={size / 2}
                cy={size / 2}
                r={radius}
                fill="none"
                stroke={PART_COLOURS[part.key]}
                strokeWidth={activeKey === part.key ? stroke + 4 : stroke}
                strokeDasharray={`${visible} ${circumference - visible}`}
                strokeDashoffset={-start}
              >
                <title>{`${part.label}: ${formatCurrency(values[part.key])} (${share(values[part.key], income)})`}</title>
              </circle>
            );
          })}
        </g>
      </svg>
      <div className="money-donut-hole">
        {activeKey ? (
          <>
            <span className="money-donut-value" style={centreFontSize(formatCurrency(values[activeKey]))}>{formatCurrency(values[activeKey])}</span>
            <span className="money-donut-label">
              {PARTS.find((part) => part.key === activeKey)?.label} · {share(values[activeKey], income)}
            </span>
          </>
        ) : (
          <>
            <span className="money-donut-value" style={centreFontSize(formatCurrency(income))}>{formatCurrency(income)}</span>
            <span className="money-donut-label">Money in</span>
          </>
        )}
      </div>
    </div>
  );

}


const WANT_CATEGORIES = ["Entertainment", "Eating_Out"];


function MoneyBreakdown({ result }) {

  // The part (Needs, Wants…) tapped on the donut or legend - its amount and share replace "Money
  // in" in the middle of the donut.
  const [activePart, setActivePart] = useState(null);

  const income = result.features.Income;
  const categories = result.spending_plan?.categories || [];

  // Spending paid from a savings goal isn't this month's income going out, so it's left out of the
  // bar above (and the model's features).
  const savingsFunded = result.savings_funded_categories || [];
  const sumOf = (items) => items.reduce((total, item) => total + item.amount, 0);

  const needs = sumOf(categories.filter((item) => item.is_essential));
  const wants = sumOf(categories.filter((item) => WANT_CATEGORIES.includes(item.category)));
  const other = sumOf(categories.filter((item) => !item.is_essential && !WANT_CATEGORIES.includes(item.category)));

  // Same rule as preprocessing.py: the model only counts the savings left after spending (capped
  // at the savings target), so show that amount here too instead of the target the user typed.
  const saving = Math.min(
    result.features.Desired_Savings || 0,
    Math.max(income - needs - wants - other, 0)
  );

  const amounts = { income, needs, wants, other, saving };

  const left = income - amounts.needs - amounts.wants - amounts.other - amounts.saving;

  const insight = left < 0
    ? <>You plan to use <strong>{formatCurrency(-left)} more</strong> than the money you have this month.</>
    : amounts.saving <= 0 && left > 0
      // The model's savings rate comes from the savings target, so money that is simply left over
      // doesn't count - say so instead of "You save RM0".
      ? <>You have <strong>{formatCurrency(left)}</strong> ({share(left, income)}) left over, but no savings target is set, so your savings rate counts as 0% and lowers your result. Set a monthly savings target to count the money you keep.</>
    : amounts.wants >= amounts.needs * 0.5
      ? <>You spend <strong>{formatCurrency(amounts.wants)}</strong> on wants, which is {share(amounts.wants, income)} of your money, compared with <strong>{formatCurrency(amounts.saving)}</strong> saved.</>
      : <>Most of your spending goes on needs. You save <strong>{formatCurrency(amounts.saving)}</strong> ({share(amounts.saving, income)}).</>;

  return (

    <div className="result-section">

      <h3>Where Your Money Goes</h3>

      <p className="money-income">
        <span className="material-symbols-outlined inline-icon" aria-hidden="true">money_bag</span> Money in (income or allowance): <strong>{formatCurrency(income)}</strong>
      </p>

      <div className="money-donut-layout">
        <MoneyDonut amounts={amounts} activeKey={activePart} onSelect={setActivePart} />
        <MoneyLegend amounts={amounts} activeKey={activePart} onSelect={setActivePart} />
      </div>

      <p className="money-insight"><span className="material-symbols-outlined inline-icon" aria-hidden="true">lightbulb</span> {insight}</p>

      {savingsFunded.length > 0 && (
        <p className="money-insight money-insight-savings">
          <span className="material-symbols-outlined inline-icon" aria-hidden="true">savings</span> Paid from your savings goals this month (not counted above):{" "}
          {savingsFunded.map((item, index) => (
            <span key={item.category}>
              {index > 0 && ", "}
              <strong>{formatCurrency(item.amount)}</strong> on {item.category.replace(/_/g, " ")}
            </span>
          ))}
          . This was money you had already saved, not this month&apos;s income.
        </p>
      )}

    </div>

  );

}

export default MoneyBreakdown;
