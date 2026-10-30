import { formatCurrency } from "../pages/aiAnalysisShared";
import { MONEY_PARTS as PARTS, share } from "./moneyParts";


// "Where Your Money Goes": the user's money for the month split into
// needs, wants, saving and what's left over - shown once, in RM, so it
// replaces separate percentage tiles. MoneyBar is shared with Compare
// Months on Financial History, so both read the same way.




// amounts: { income, needs, wants, other, saving } in RM
// activeKey / onSelect are optional: Compare Months uses them so tapping
// a part (or its legend entry) shows that part's amounts.
export function MoneyBar({ amounts, activeKey = null, onSelect = null }) {

  const { income, needs, wants, other = 0, saving } = amounts;
  const left = Math.max(income - needs - wants - other - saving, 0);
  const values = { needs, wants, other, saving, left };

  // If spending and saving add up to more than income, the bar is
  // scaled to that total instead so it never overflows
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


const WANT_CATEGORIES = ["Entertainment", "Eating_Out"];


function MoneyBreakdown({ result }) {

  const income = result.features.Income;
  const categories = result.spending_plan?.categories || [];

  // Spending paid from a savings goal isn't this month's income going
  // out, so it's left out of the bar above (and the model's features)
  // - listed here so the user can still see where that money went.
  const savingsFunded = result.savings_funded_categories || [];
  const sumOf = (items) => items.reduce((total, item) => total + item.amount, 0);

  const amounts = {
    income,
    needs: sumOf(categories.filter((item) => item.is_essential)),
    wants: sumOf(categories.filter((item) => WANT_CATEGORIES.includes(item.category))),
    other: sumOf(categories.filter((item) => !item.is_essential && !WANT_CATEGORIES.includes(item.category))),
    saving: result.features.Desired_Savings
  };

  const left = income - amounts.needs - amounts.wants - amounts.other - amounts.saving;

  const insight = left < 0
    ? <>You plan to use <strong>{formatCurrency(-left)} more</strong> than the money you have this month.</>
    : amounts.wants >= amounts.needs * 0.5
      ? <>You spend <strong>{formatCurrency(amounts.wants)}</strong> on wants - that&apos;s {share(amounts.wants, income)} of your money, compared with <strong>{formatCurrency(amounts.saving)}</strong> saved.</>
      : <>Most of your spending goes on needs. You save <strong>{formatCurrency(amounts.saving)}</strong> ({share(amounts.saving, income)}).</>;

  return (

    <div className="result-section">

      <h3>Where Your Money Goes</h3>

      <p className="money-income">
        <span className="material-symbols-outlined inline-icon" aria-hidden="true">payments</span> Money in (income or allowance): <strong>{formatCurrency(income)}</strong>
      </p>

      <MoneyBar amounts={amounts} />
      <MoneyLegend amounts={amounts} />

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
