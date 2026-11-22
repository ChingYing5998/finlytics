import { useEffect, useState } from "react";

import { apiRequest } from "../api";
import { BEHAVIOUR_META, formatMonthLabel } from "../pages/aiAnalysisShared";


const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const shortMonth = (month) => MONTH_SHORT[Number(month.split("-")[1]) - 1];

const percent = (value) => `${(value * 100).toFixed(1)}%`;

// Axis ticks are whole steps (0%, 10%, 20%...), so no decimal
const tickLabel = (value) => `${Math.round(value * 100)}%`;

// One decimal, for the healthy range (e.g. 13.0% to 16.5%)
const percent1 = (value) => `${(value * 100).toFixed(1)}%`;

const money = (amount) =>
  `RM${Number(amount).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

// Chart geometry (SVG units; the SVG scales to the card width)
const WIDTH = 520;
const HEIGHT = 210;
const PAD = { left: 44, right: 16, top: 24, bottom: 28 };


// One summary sentence from the user's own months
function describeProgress(months, range) {

  const withRate = months.filter((entry) => entry.savings_rate !== null);

  if (withRate.length === 0) {
    return "Log your income and spending to see how your savings rate changes from month to month.";
  }

  const latest = withRate[withRate.length - 1];
  const lowest = withRate.reduce((low, entry) => (entry.savings_rate < low.savings_rate ? entry : low));

  let sentence = `In ${formatMonthLabel(latest.month)}, you saved ${money(latest.savings_rate * latest.income)}, which is ${percent(latest.savings_rate)} of your income.`;

  const rangeText = `${percent1(range.q25)} to ${percent1(range.q75)} of their income`;

  if (latest.savings_rate > range.q75) {
    sentence += ` People with healthy spending usually save ${rangeText}, so you're saving more than most of them. Well done!`;
  } else if (latest.savings_rate >= range.q25) {
    sentence += ` That's in line with people with healthy spending, who usually save ${rangeText}. Keep it up!`;
  } else {
    sentence += ` People with healthy spending usually save ${rangeText}, so try to set aside a little more each month.`;
  }

  if (withRate.length > 1 && lowest.month !== latest.month) {
    sentence += ` Your lowest month was ${formatMonthLabel(lowest.month)}, when you saved ${percent(lowest.savings_rate)}.`;
  }

  return sentence;

}


function SavingsRateChart({ months, range }) {

  const [hovered, setHovered] = useState(null);

  // Top of the chart: the next 5% step above the highest value
  const highest = Math.max(0.2, range.q75 + 0.05, ...months.map((entry) => entry.savings_rate || 0));
  const maxRate = Math.ceil((highest + 0.001) / 0.05) * 0.05;
  const plotWidth = WIDTH - PAD.left - PAD.right;
  const plotHeight = HEIGHT - PAD.top - PAD.bottom;
  const step = months.length > 1 ? plotWidth / (months.length - 1) : 0;

  const x = (index) => PAD.left + (months.length > 1 ? index * step : plotWidth / 2);
  const y = (rate) => PAD.top + plotHeight - (rate / maxRate) * plotHeight;

  const tickStep = maxRate > 0.5 ? 0.1 : 0.05;
  const ticks = Array.from(
    { length: Math.round(maxRate / tickStep) + 1 },
    (_, index) => Math.round(index * tickStep * 100) / 100
  );

  // Line segments only join months that both have a savings rate
  const segments = [];
  months.forEach((entry, index) => {
    const previous = months[index - 1];
    if (index > 0 && entry.savings_rate !== null && previous.savings_rate !== null) {
      segments.push(`M${x(index - 1)},${y(previous.savings_rate)} L${x(index)},${y(entry.savings_rate)}`);
    }
  });

  const hoveredEntry = hovered !== null ? months[hovered] : null;

  return (

    <div className="progress-chart" onMouseLeave={() => setHovered(null)}>

      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-label="Savings rate by month">

        {ticks.map((tick) => (
          <g key={tick}>
            <line className="progress-grid" x1={PAD.left} x2={WIDTH - PAD.right} y1={y(tick)} y2={y(tick)} />
            <text className="progress-axis" x={PAD.left - 8} y={y(tick) + 4} textAnchor="end">{tickLabel(tick)}</text>
          </g>
        ))}

        {/* Healthy range: middle 50% of Healthy users in the dataset */}
        <rect
          className="progress-band"
          x={PAD.left}
          width={plotWidth}
          y={y(range.q75)}
          height={y(range.q25) - y(range.q75)}
        />

        <path className="progress-line" d={segments.join(" ")} />

        {months.map((entry, index) => (
          <g key={entry.month}>
            <text className="progress-axis" x={x(index)} y={HEIGHT - 8} textAnchor="middle">
              {shortMonth(entry.month)}
            </text>
            {entry.savings_rate !== null && (
              <circle
                className={`progress-dot ${hovered === index ? "progress-dot-active" : ""}`}
                cx={x(index)}
                cy={y(entry.savings_rate)}
                r={hovered === index ? 6 : 4.5}
              />
            )}
            {/* Larger invisible hover target for each month */}
            <rect
              className="progress-hit"
              x={x(index) - (step || plotWidth) / 2}
              y={PAD.top}
              width={step || plotWidth}
              height={plotHeight}
              onMouseEnter={() => setHovered(index)}
            />
          </g>
        ))}

      </svg>

      {hoveredEntry && (
        <div
          className="progress-tooltip"
          style={{ left: `${(x(hovered) / WIDTH) * 100}%` }}
        >
          <strong>{formatMonthLabel(hoveredEntry.month)}</strong>
          <span>
            {hoveredEntry.savings_rate !== null
              ? `Savings rate ${percent(hoveredEntry.savings_rate)}`
              : "No income logged"}
          </span>
        </div>
      )}

      {months.filter((entry) => entry.savings_rate !== null).length < 3 && (
        <p className="progress-chart-note">
          More months will appear here as you log your income each month.
        </p>
      )}

      <div className="progress-legend">
        <span className="progress-legend-item">
          <span className="progress-legend-line" />
          Your savings rate
        </span>
        <span className="progress-legend-item">
          <span className="progress-legend-band" />
          Healthy users usually save {percent1(range.q25)} to {percent1(range.q75)}
        </span>
      </div>

    </div>

  );

}


// "Your Progress" on the Dashboard: savings rate per month compared with healthy users in the
// dataset, and each month's Monthly Analysis result.
function ProgressSection({ userId }) {

  const [months, setMonths] = useState(6);
  const [data, setData] = useState(null);

  useEffect(() => {

    apiRequest(`/financial-progress?user_id=${userId}&months=${months}`)
      .then(setData)
      .catch(() => setData(null));

  }, [userId, months]);

  if (!data) return null;

  const counts = { Healthy: 0, Moderate: 0, Unhealthy: 0 };
  data.months.forEach((entry) => {
    if (counts[entry.spending_behaviour] !== undefined) counts[entry.spending_behaviour] += 1;
  });

  return (

    <section className="progress-section">

      <div className="progress-section-header">

        <div>
          <h2>
            <span className="section-icon-badge section-icon-badge-accent">
              <span className="material-symbols-outlined" aria-hidden="true">trending_up</span>
            </span>
            Your Progress
          </h2>
          <p className="section-description">How your saving and spending behaviour has changed over time.</p>
        </div>

        <select
          className="trend-months-select"
          value={months}
          onChange={(event) => setMonths(Number(event.target.value))}
          aria-label="Progress range"
        >
          <option value={3}>Last 3 Months</option>
          <option value={6}>Last 6 Months</option>
          <option value={12}>Last 12 Months</option>
        </select>

      </div>

      <div className="progress-cards">

        <div className="card">
          <h3>Savings rate by month</h3>
          <p className="section-description">
            Share of income saved each month, compared with healthy users in the dataset.
          </p>
          <SavingsRateChart months={data.months} range={data.healthy_range} />
        </div>

        <div className="card">

          <h3>Spending behaviour history</h3>
          <p className="section-description">Result of each Monthly Analysis.</p>

          <div className="progress-history">
            {data.months.map((entry) => {
              const meta = BEHAVIOUR_META[entry.spending_behaviour];
              return (
                <div className="progress-history-cell" key={entry.month}>
                  <span className="progress-history-month">{shortMonth(entry.month)}</span>
                  {meta ? (
                    <span className={`progress-badge progress-badge-${entry.spending_behaviour.toLowerCase()}`}>
                      <span className="material-symbols-outlined" aria-hidden="true">{meta.icon}</span>
                      {entry.spending_behaviour}
                    </span>
                  ) : (
                    <span className="progress-badge progress-badge-none">Not analysed</span>
                  )}
                </div>
              );
            })}
          </div>

          <div className="progress-counts">
            {Object.entries(counts).map(([behaviour, count]) => (
              <div key={behaviour}>
                <strong>{count}</strong>
                <span>{behaviour}</span>
              </div>
            ))}
          </div>

          <p className="progress-summary">
            <span className="material-symbols-outlined" aria-hidden="true">lightbulb</span>
            {describeProgress(data.months, data.healthy_range)}
          </p>

        </div>

      </div>

    </section>

  );

}

export default ProgressSection;
