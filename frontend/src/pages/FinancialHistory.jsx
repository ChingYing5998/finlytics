import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";

import { apiRequest } from "../api";
import { useAuth } from "../context/useAuth";
import { BEHAVIOUR_META, formatCurrency, formatMonthLabel } from "./aiAnalysisShared";
import IncomeExpensesChart from "../components/IncomeExpensesChart";
import ExportReportModal from "../components/ExportReportModal";
import { MoneyBar, MoneyLegend } from "../components/MoneyBreakdown";
import { MONEY_PARTS, share } from "../components/moneyParts";
import BehaviourIcon from "../components/BehaviourIcon";
import "../App.css";


const PAGE_SIZE = 8;

const formatDateTime = (isoString) => {

  if (!isoString) return "—";

  const date = new Date(isoString);

  if (Number.isNaN(date.getTime())) return "—";

  return date.toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "2-digit"
  }) + " " + date.toLocaleTimeString(undefined, {
    hour: "2-digit",
    minute: "2-digit"
  });

};

// Compare Months: the two months' money side by side as "Where Your
// Money Goes" bars, then what changed in plain words - for first-time
// users, the answer first and no ratios.

const BEHAVIOUR_RANK = { Healthy: 0, Moderate: 1, Unhealthy: 2 };

const ChangeNote = ({ value1, value2, lowerIsBetter = false }) => {

  const delta = value2 - value1;

  if (Math.abs(delta) < 0.5) {
    return <span className="compare-month-note">no change</span>;
  }

  const better = lowerIsBetter ? delta < 0 : delta > 0;

  return (
    <span className={`compare-month-note ${better ? "compare-month-note-good" : "compare-month-note-bad"}`}>
      {delta > 0 ? "▲" : "▼"} {formatCurrency(Math.abs(delta))} {delta > 0 ? "more" : "less"}
    </span>
  );

};

// Change in a ratio, in percentage points
const RatioNote = ({ value1, value2, lowerIsBetter = false }) => {

  const delta = (value2 - value1) * 100;

  if (Math.abs(delta) < 0.5) {
    return <span className="compare-month-note">no change</span>;
  }

  const better = lowerIsBetter ? delta < 0 : delta > 0;

  return (
    <span className={`compare-month-note ${better ? "compare-month-note-good" : "compare-month-note-bad"}`}>
      {delta > 0 ? "▲" : "▼"} {Math.abs(delta).toFixed(1)} points {better ? "(better)" : "(worse)"}
    </span>
  );

};

const percent1 = (value) => `${(value * 100).toFixed(1)}%`;

// "2026-09" -> "Sep", for the short "from ... in Sep" lines
const shortMonth = (month) =>
  ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][Number(month.split("-")[1]) - 1];

function CompareMonths({ period1, period2 }) {

  // Which part of the bars (Needs, Wants…) was tapped - shows that
  // part's amount for both months under the legend
  const [activePart, setActivePart] = useState(null);

  const amounts = (period) => ({
    income: period.income,
    needs: period.needs,
    wants: period.wants,
    other: period.other,
    saving: period.saving
  });

  const rank1 = BEHAVIOUR_RANK[period1.spending_behaviour];
  const rank2 = BEHAVIOUR_RANK[period2.spending_behaviour];
  const tone = rank2 < rank1 ? "good" : rank2 > rank1 ? "bad" : "same";

  const savedMore = period2.saving - period1.saving;
  const wantsLess = period1.wants - period2.wants;

  const boxes = [
    { icon: "money_bag", label: "Money in", key: "income", lowerIsBetter: false },
    { icon: "savings", label: "You saved", key: "saving", lowerIsBetter: false },
    { icon: "shopping_bag", label: "Spent on wants", key: "wants", lowerIsBetter: true },
    { icon: "home", label: "Spent on needs", key: "needs", lowerIsBetter: true }
  ];

  return (

    <div className="compare-months">

      <div className={`compare-months-answer compare-months-answer-${tone}`}>
        <p>
          {tone === "good" && <>Your spending behaviour improved from <strong>{period1.spending_behaviour}</strong> to <strong>{period2.spending_behaviour}</strong>.</>}
          {tone === "bad" && <>Your spending behaviour went from <strong>{period1.spending_behaviour}</strong> to <strong>{period2.spending_behaviour}</strong>.</>}
          {tone === "same" && <>Your spending behaviour stayed <strong>{period2.spending_behaviour}</strong>.</>}
        </p>
        <p>
          {savedMore > 0.5
            ? <>You saved <strong>{formatCurrency(savedMore)} more</strong></>
            : savedMore < -0.5
              ? <>You saved <strong>{formatCurrency(-savedMore)} less</strong></>
              : <>Your savings stayed the same</>}
          {" and "}
          {wantsLess > 0.5
            ? <>spent <strong>{formatCurrency(wantsLess)} less</strong> on wants</>
            : wantsLess < -0.5
              ? <>spent <strong>{formatCurrency(-wantsLess)} more</strong> on wants</>
              : <>spent the same on wants</>}
          {" than in "}{formatMonthLabel(period1.month)}.
        </p>
      </div>

      <p className="compare-months-title">Where your money went</p>

      {[period1, period2].map((period) => (
        <div className="compare-months-row" key={period.month}>
          <span className="compare-months-row-label">
            {formatMonthLabel(period.month)}
            <span className={`status-badge ${BEHAVIOUR_META[period.spending_behaviour]?.className || ""}`}>
              <BehaviourIcon behaviour={period.spending_behaviour} /> {period.spending_behaviour}
            </span>
          </span>
          <MoneyBar amounts={amounts(period)} activeKey={activePart} onSelect={setActivePart} />
        </div>
      ))}

      <div className="compare-months-legend">
        {/* Combined amounts, so the legend lists every part either month has */}
        <MoneyLegend
          amounts={{
            income: period1.income + period2.income,
            needs: period1.needs + period2.needs,
            wants: period1.wants + period2.wants,
            other: period1.other + period2.other,
            saving: period1.saving + period2.saving
          }}
          showValues={false}
          activeKey={activePart}
          onSelect={setActivePart}
        />
      </div>

      {activePart ? (
        <div className="compare-months-part-detail">
          <strong>{MONEY_PARTS.find((part) => part.key === activePart)?.label}</strong>
          {[period1, period2].map((period) => {
            const values = amounts(period);
            const left = Math.max(values.income - values.needs - values.wants - (values.other || 0) - values.saving, 0);
            const amount = activePart === "left" ? left : values[activePart] || 0;
            return (
              <span key={period.month}>
                {formatMonthLabel(period.month)}: <strong>{formatCurrency(amount)}</strong>
                {values.income > 0 && <> ({share(amount, values.income)} of income)</>}
              </span>
            );
          })}
        </div>
      ) : (
        <p className="compare-months-hint">Tap a colour (or a part of the bar) to see its amount for each month.</p>
      )}

      <p className="compare-months-title">What changed</p>

      <div className="compare-months-grid">
        {boxes.map((box) => (
          <div className="compare-month-box" key={box.key}>
            <span className="compare-month-label"><span className="material-symbols-outlined inline-icon" aria-hidden="true">{box.icon}</span> {box.label}</span>
            <span className="compare-month-value">{formatCurrency(period2[box.key])}</span>
            <span className="compare-month-from">from {formatCurrency(period1[box.key])} in {shortMonth(period1.month)}</span>
            <ChangeNote value1={period1[box.key]} value2={period2[box.key]} lowerIsBetter={box.lowerIsBetter} />
          </div>
        ))}
      </div>

      <p className="compare-months-title">What the model looked at</p>
      <p className="compare-months-hint">
        The three ratios used to decide Healthy, Moderate or Unhealthy.
      </p>

      <div className="compare-months-grid">
        {[
          { icon: "savings", label: "Savings rate", key: "savings_rate", lowerIsBetter: false },
          { icon: "receipt_long", label: "Expense ratio", key: "expense_ratio", lowerIsBetter: true },
          { icon: "home", label: "Essential spending ratio", key: "essential_spending_ratio", lowerIsBetter: true }
        ].filter((box) => typeof period1[box.key] === "number" && typeof period2[box.key] === "number").map((box) => (
          <div className="compare-month-box" key={box.key}>
            <span className="compare-month-label"><span className="material-symbols-outlined inline-icon" aria-hidden="true">{box.icon}</span> {box.label}</span>
            <span className="compare-month-value">{percent1(period2[box.key])}</span>
            <span className="compare-month-from">from {percent1(period1[box.key])} in {shortMonth(period1.month)}</span>
            <RatioNote value1={period1[box.key]} value2={period2[box.key]} lowerIsBetter={box.lowerIsBetter} />
          </div>
        ))}
      </div>

      {(() => {

        const before = period1.unnecessary_spending;
        const after = period2.unnecessary_spending;
        const tone = after < before - 0.5 ? "good" : after > before + 0.5 ? "bad" : before < 0.5 && after < 0.5 ? "good" : "same";

        return (
          <div className={`compare-months-unnecessary compare-months-unnecessary-${tone}`}>
            <span className="material-symbols-outlined" aria-hidden="true">
              {tone === "good" ? "check_circle" : tone === "bad" ? "warning" : "shopping_bag"}
            </span>
            <p>
              <strong>Unnecessary spending</strong> (wants above what&apos;s normal for your income):{" "}
              {before < 0.5 && after < 0.5 ? (
                <>none in either month. Well done!</>
              ) : (
                <>
                  <strong>{formatCurrency(before)}</strong> in {formatMonthLabel(period1.month)} and{" "}
                  <strong>{formatCurrency(after)}</strong> in {formatMonthLabel(period2.month)}
                  {after < before - 0.5 && <>, down {formatCurrency(before - after)}. Keep going!</>}
                  {after > before + 0.5 && <>, up {formatCurrency(after - before)}.</>}
                  {Math.abs(after - before) <= 0.5 && <>.</>}
                </>
              )}
            </p>
          </div>
        );

      })()}

      <p className="section-description how-it-works-note">Based on your Monthly Analysis for each month.</p>

    </div>

  );

}

function FinancialHistory() {

  const { user } = useAuth();
  const navigate = useNavigate();

  const [trendsMonths, setTrendsMonths] = useState(6);
  const [trends, setTrends] = useState(null);
  const [trendsLoading, setTrendsLoading] = useState(true);

  const [history, setHistory] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [monthFilter, setMonthFilter] = useState("");
  // "" (all) | "monthly" | "quick" - Quick Analysis results have no month
  const [typeFilter, setTypeFilter] = useState("");
  const [page, setPage] = useState(1);

  const [showExportReport, setShowExportReport] = useState(false);

  // Compare Periods - a separate feature from Export Report above:
  // picks two already-analysed months and shows how they differ,
  // rather than listing a continuous range. Defaults fill in once
  // availableMonths is known (below), so Compare works without the
  // user having to pick anything first.
  const [compareMonth1, setCompareMonth1] = useState("");
  const [compareMonth2, setCompareMonth2] = useState("");
  const [compareResult, setCompareResult] = useState(null);
  const [compareLoading, setCompareLoading] = useState(false);
  const [compareError, setCompareError] = useState("");

  useEffect(() => {

    // eslint-disable-next-line react-hooks/set-state-in-effect -- standard fetch-on-mount/range-change loading pattern
    setTrendsLoading(true);

    apiRequest(`/financial-trends?user_id=${user.user_id}&months=${trendsMonths}`)
      .then((data) => setTrends(data))
      .catch(() => setTrends(null))
      .finally(() => setTrendsLoading(false));

  }, [user.user_id, trendsMonths]);

  useEffect(() => {

    // eslint-disable-next-line react-hooks/set-state-in-effect -- standard fetch-on-mount loading pattern
    setLoading(true);
    setError("");

    apiRequest(`/financial-history?user_id=${user.user_id}`)
      .then((data) => setHistory(data.history))
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));

  }, [user.user_id]);

  const monthlySummary = trends?.monthly_summary || [];

  const hasTrendData = monthlySummary.some(
    (entry) => entry.income > 0 || entry.total_expenses > 0
  );

  // Backend returns oldest-first; most recent analysis belongs at
  // the top of the table.
  const sortedHistory = useMemo(
    () => (history ? [...history].reverse() : []),
    [history]
  );

  const availableMonths = useMemo(() => {

    const months = new Set(
      sortedHistory.map((entry) => entry.analysed_month).filter(Boolean)
    );

    return Array.from(months).sort().reverse();

  }, [sortedHistory]);

  // Default Compare Periods to the two most recent analysed months
  // (availableMonths is newest-first) so the card is immediately
  // usable - only runs once defaults haven't been picked yet.
  useEffect(() => {

    if (availableMonths.length < 2) return;

    if (!compareMonth1 && !compareMonth2) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time default fill once months are known
      setCompareMonth1(availableMonths[1]);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time default fill once months are known
      setCompareMonth2(availableMonths[0]);
    }

  }, [availableMonths, compareMonth1, compareMonth2]);

  const runCompare = () => {

    if (!compareMonth1 || !compareMonth2) return;

    setCompareLoading(true);
    setCompareError("");

    apiRequest(
      `/financial-history/compare?user_id=${user.user_id}&month1=${compareMonth1}&month2=${compareMonth2}`
    )
      .then((data) => setCompareResult(data))
      .catch((err) => setCompareError(err.message))
      .finally(() => setCompareLoading(false));

  };

  const filteredHistory = useMemo(() => {

    return sortedHistory.filter((entry) => {

      if (monthFilter && entry.analysed_month !== monthFilter) return false;

      if (typeFilter === "monthly" && !entry.analysed_month) return false;

      if (typeFilter === "quick" && entry.analysed_month) return false;

      return true;

    });

  }, [sortedHistory, monthFilter, typeFilter]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- a changed filter invalidates whatever page was being viewed
    setPage(1);
  }, [monthFilter, typeFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredHistory.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);

  const pagedHistory = filteredHistory.slice(
    (currentPage - 1) * PAGE_SIZE,
    currentPage * PAGE_SIZE
  );

  return (

    <div className="financial-history-page">

      <div className="dashboard-header">

        <div className="dashboard-header-top">

          <div>
            <h1 className="dashboard-title">Financial History</h1>
            <p className="dashboard-header-sub">View your past financial activity and spending analyses.</p>
          </div>

          <div className="dashboard-header-controls">

            <select
              className="simple-select"
              value={trendsMonths}
              onChange={(event) => setTrendsMonths(Number(event.target.value))}
            >
              <option value={3}>Last 3 Months</option>
              <option value={6}>Last 6 Months</option>
              <option value={12}>Last 12 Months</option>
            </select>

            <button
              type="button"
              className="predict-button dashboard-header-action-button"
              onClick={() => setShowExportReport(true)}
            >
              <span className="material-symbols-outlined button-icon" aria-hidden="true">download</span>Export
            </button>

          </div>

        </div>

      </div>


      <section className="card">

        <h2><span className="section-icon-badge section-icon-badge-accent"><span className="material-symbols-outlined" aria-hidden="true">bar_chart</span></span> Monthly Cash Flow</h2>

        <p className="section-description">
          Your monthly income and expenses over the last {monthlySummary.length || trendsMonths} months.
        </p>

        {trendsLoading ? (

          <p className="section-description">Loading...</p>

        ) : !hasTrendData ? (

          <p className="section-description">
            No income or expenses logged yet.{" "}
            <Link to="/expenses">Add a transaction</Link>
          </p>

        ) : (

          <IncomeExpensesChart monthlySummary={monthlySummary} />

        )}

      </section>


      <section className="card">

        <h2><span className="section-icon-badge section-icon-badge-accent"><span className="material-symbols-outlined" aria-hidden="true">compare_arrows</span></span> Compare Months</h2>

        <p className="section-description">
          See how your money changed between two months you analysed.
        </p>

        {availableMonths.length < 2 ? (

          <p className="section-description">
            Need at least two analysed months to compare.{" "}
            <Link to="/ai-analysis">Run a Monthly Analysis</Link>
          </p>

        ) : (

          <>

            <div className="compare-periods-selectors">

              <div className="form-group">
                <label htmlFor="compare_month1">Period 1</label>
                <select
                  id="compare_month1"
                  className="simple-select"
                  value={compareMonth1}
                  onChange={(event) => setCompareMonth1(event.target.value)}
                >
                  {availableMonths.map((month) => (
                    <option key={month} value={month}>{formatMonthLabel(month)}</option>
                  ))}
                </select>
              </div>

              <span className="compare-periods-vs">vs</span>

              <div className="form-group">
                <label htmlFor="compare_month2">Period 2</label>
                <select
                  id="compare_month2"
                  className="simple-select"
                  value={compareMonth2}
                  onChange={(event) => setCompareMonth2(event.target.value)}
                >
                  {availableMonths.map((month) => (
                    <option key={month} value={month}>{formatMonthLabel(month)}</option>
                  ))}
                </select>
              </div>

              <button
                type="button"
                className="predict-button predict-button--compact"
                onClick={runCompare}
                disabled={compareLoading || compareMonth1 === compareMonth2}
              >
                {compareLoading ? "Comparing..." : "Compare"}
              </button>

            </div>

            {compareMonth1 === compareMonth2 && (
              <p className="form-error">Pick two different months to compare.</p>
            )}

            {compareError && <p className="form-error">{compareError}</p>}

            {compareResult && (

              (!compareResult.period1.found || !compareResult.period2.found) ? (

                <p className="section-description">
                  No spending analysis was found for{" "}
                  {!compareResult.period1.found && formatMonthLabel(compareResult.period1.month)}
                  {!compareResult.period1.found && !compareResult.period2.found && " or "}
                  {!compareResult.period2.found && formatMonthLabel(compareResult.period2.month)}
                  . Run one from Monthly Analysis first.
                </p>

              ) : (

                <>

                  <CompareMonths period1={compareResult.period1} period2={compareResult.period2} />

                </>

              )

            )}

          </>

        )}

      </section>


      <section className="card">

        <h2><span className="section-icon-badge section-icon-badge-accent"><span className="material-symbols-outlined" aria-hidden="true">analytics</span></span> Spending Analysis History</h2>

          <p className="section-description">
            View all the analyses you&apos;ve run, most recent first. <strong>Monthly</strong> uses that
            month&apos;s recorded expenses; <strong>Quick Analysis</strong> uses amounts you typed in. Click a
            row to see the full analysis.
          </p>

          <div className="financial-history-filters">

            <select
              className="simple-select"
              value={monthFilter}
              onChange={(event) => setMonthFilter(event.target.value)}
              disabled={typeFilter === "quick"}
              aria-label="Month"
            >
              <option value="">All Months</option>
              {availableMonths.map((month) => (
                <option key={month} value={month}>{formatMonthLabel(month)}</option>
              ))}
            </select>

            <select
              className="simple-select"
              value={typeFilter}
              onChange={(event) => {
                setTypeFilter(event.target.value);
                // Quick Analysis results have no month, so a month filter
                // would hide them all
                if (event.target.value === "quick") setMonthFilter("");
              }}
              aria-label="Analysis type"
            >
              <option value="">All Types</option>
              <option value="monthly">Monthly</option>
              <option value="quick">Quick Analysis</option>
            </select>

          </div>

          {error && <p className="form-error">{error}</p>}

          {loading && (
            <p className="section-description">Loading...</p>
          )}

          {!loading && !error && filteredHistory.length === 0 && (

            <p className="section-description">
              {history && history.length === 0 ? (
                <>No analyses yet. <Link to="/ai-analysis">Run your first Monthly Analysis</Link></>
              ) : (
                <>No analyses match this filter.</>
              )}
            </p>

          )}

          {!loading && !error && pagedHistory.length > 0 && (

            <div className="table-scroll-wrap">

              <table className="data-table">

                <thead>
                  <tr>
                    <th>Date &amp; Time</th>
                    <th>Month Analysed</th>
                    <th>Type</th>
                    <th>Behaviour</th>
                    <th>Confidence</th>
                    <th>Income</th>
                    <th>Desired Savings</th>
                    <th>Action</th>
                  </tr>
                </thead>

                <tbody>

                  {pagedHistory.map((entry) => {

                    const meta = BEHAVIOUR_META[entry.spending_behaviour];
                    const confidence = entry[`${entry.spending_behaviour}_probability`];

                    return (

                      <tr
                        key={entry.prediction_id}
                        className="financial-history-row"
                        onClick={() => navigate(`/financial-history/${entry.prediction_id}`)}
                      >

                        <td className="financial-history-datetime-cell">{formatDateTime(entry.created_at)}</td>

                        <td>
                          <div className="financial-history-month-cell">
                            <span>
                              {entry.analysed_month
                                ? formatMonthLabel(entry.analysed_month)
                                : "—"}
                            </span>
                            {entry.is_latest_for_month === 1 && (
                              <span className="financial-history-latest-tag">Latest</span>
                            )}
                          </div>
                        </td>

                        <td>
                          <span className={`analysis-type-tag ${entry.analysed_month ? "analysis-type-tag-monthly" : "analysis-type-tag-quick"}`}>
                            {entry.analysed_month ? "Monthly" : "Quick Analysis"}
                          </span>
                        </td>

                        <td>
                          <span className={`status-badge ${meta?.className || ""}`}>
                            <BehaviourIcon behaviour={entry.spending_behaviour} /> {entry.spending_behaviour}
                          </span>
                        </td>

                        <td>{(confidence * 100).toFixed(2)}%</td>

                        <td>{formatCurrency(entry.Income)}</td>

                        <td>{formatCurrency(entry.Desired_Savings)}</td>

                        <td className="financial-history-action-cell">

                          <Link
                            to={`/financial-history/${entry.prediction_id}`}
                            className="view-button"
                            onClick={(event) => event.stopPropagation()}
                          >
                            View
                          </Link>

                        </td>

                      </tr>

                    );

                  })}

                </tbody>

              </table>

            </div>

          )}

          {filteredHistory.length > 0 && (
            <p className="section-description pagination-summary">
              Showing {filteredHistory.length} {filteredHistory.length === 1 ? "analysis" : "analyses"}
            </p>
          )}

          {totalPages > 1 && (

            <div className="pagination-row">

              <button
                type="button"
                className="pagination-arrow-btn"
                onClick={() => setPage((current) => Math.max(1, current - 1))}
                disabled={currentPage === 1}
                aria-label="Previous page"
              >
                ‹
              </button>

              <div className="pagination-pages">

                {Array.from({ length: totalPages }, (_, index) => index + 1).map((pageNumber) => (

                  <button
                    key={pageNumber}
                    type="button"
                    className={`pagination-page-btn ${pageNumber === currentPage ? "pagination-page-btn-active" : ""}`}
                    onClick={() => setPage(pageNumber)}
                  >
                    {pageNumber}
                  </button>

                ))}

              </div>

              <button
                type="button"
                className="pagination-arrow-btn"
                onClick={() => setPage((current) => Math.min(totalPages, current + 1))}
                disabled={currentPage === totalPages}
                aria-label="Next page"
              >
                ›
              </button>

            </div>

          )}

        </section>


      {showExportReport && (
        <ExportReportModal
          userId={user.user_id}
          onClose={() => setShowExportReport(false)}
        />
      )}

    </div>

  );

}

export default FinancialHistory;
