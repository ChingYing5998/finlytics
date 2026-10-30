import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";

import { apiRequest, API_BASE } from "../api";
import { useAuth } from "../context/useAuth";
import { BEHAVIOUR_META, formatCurrency, formatPercent1, formatMonthLabel } from "./aiAnalysisShared";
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
    { icon: "payments", label: "Money in", key: "income", lowerIsBetter: false },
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
            <span className="compare-month-value">
              {formatCurrency(period1[box.key])} ➜ {formatCurrency(period2[box.key])}
            </span>
            <ChangeNote value1={period1[box.key]} value2={period2[box.key]} lowerIsBetter={box.lowerIsBetter} />
          </div>
        ))}
      </div>

      <p className="compare-months-unnecessary">
        <span className="material-symbols-outlined inline-icon" aria-hidden="true">shopping_bag</span> <strong>Unnecessary spending</strong> (wants above what&apos;s normal for your money):{" "}
        <strong>{formatCurrency(period1.unnecessary_spending)} ➜ {formatCurrency(period2.unnecessary_spending)}</strong>
        {period2.unnecessary_spending < period1.unnecessary_spending - 0.5 && <> - down {formatCurrency(period1.unnecessary_spending - period2.unnecessary_spending)}. Keep going! 👍</>}
        {period2.unnecessary_spending > period1.unnecessary_spending + 0.5 && <> - up {formatCurrency(period2.unnecessary_spending - period1.unnecessary_spending)}.</>}
      </p>

      <p className="section-description how-it-works-note">Based on your AI Analysis for each month.</p>

    </div>

  );

}

function FinancialHistory() {

  const { user } = useAuth();

  const [trendsMonths, setTrendsMonths] = useState(6);
  const [trends, setTrends] = useState(null);
  const [trendsLoading, setTrendsLoading] = useState(true);

  const [history, setHistory] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [monthFilter, setMonthFilter] = useState("");
  const [page, setPage] = useState(1);

  const [selectedId, setSelectedId] = useState(null);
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
  const [compareExporting, setCompareExporting] = useState(false);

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

  const exportComparison = async () => {

    if (!compareMonth1 || !compareMonth2) return;

    setCompareExporting(true);
    setCompareError("");

    try {

      const response = await fetch(
        `${API_BASE}/export/comparison?user_id=${user.user_id}&month1=${compareMonth1}&month2=${compareMonth2}`
      );

      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error || "Comparison report generation failed.");
      }

      const blob = await response.blob();
      const url = URL.createObjectURL(blob);

      const link = document.createElement("a");
      link.href = url;
      link.download = `Finlytics_Comparison_${compareMonth1}_vs_${compareMonth2}.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();

      URL.revokeObjectURL(url);

    } catch (err) {

      setCompareError(err.message);

    } finally {

      setCompareExporting(false);

    }

  };

  const filteredHistory = useMemo(() => {

    return sortedHistory.filter((entry) => {

      if (monthFilter && entry.analysed_month !== monthFilter) return false;

      return true;

    });

  }, [sortedHistory, monthFilter]);

  // Whenever the filtered set changes, make sure something sensible
  // stays selected - default to the most recent match rather than
  // leaving the summary panel pointed at a row that's been filtered
  // out.
  useEffect(() => {

    if (filteredHistory.length === 0) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- keeps selection in sync with the filtered list
      setSelectedId(null);
      return;
    }

    if (!filteredHistory.some((entry) => entry.prediction_id === selectedId)) {
      setSelectedId(filteredHistory[0].prediction_id);
    }

    // eslint-disable-next-line react-hooks/exhaustive-deps -- only re-run when the filtered set itself changes, not on every selectedId change
  }, [filteredHistory]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- a changed filter invalidates whatever page was being viewed
    setPage(1);
  }, [monthFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredHistory.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);

  const pagedHistory = filteredHistory.slice(
    (currentPage - 1) * PAGE_SIZE,
    currentPage * PAGE_SIZE
  );

  const selectedEntry = filteredHistory.find(
    (entry) => entry.prediction_id === selectedId
  ) || null;

  const selectedMonthSummary = selectedEntry?.analysed_month
    ? monthlySummary.find((entry) => entry.month === selectedEntry.analysed_month)
    : null;

  const selectedSavingsRate = selectedEntry && selectedEntry.Income > 0
    ? selectedEntry.Desired_Savings / selectedEntry.Income
    : null;

  const selectedExpenseRatio = selectedEntry && selectedMonthSummary && selectedEntry.Income > 0
    ? selectedMonthSummary.total_expenses / selectedEntry.Income
    : null;

  return (

    <div className="financial-history-page">

      <div className="dashboard-header">

        <div className="dashboard-header-top">

          <div>
            <h1 className="dashboard-title">Financial History</h1>
            <p className="dashboard-header-sub">View your past financial activity and AI spending analyses.</p>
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
              <span className="material-symbols-outlined button-icon" aria-hidden="true">download</span>Export Report
            </button>

          </div>

        </div>

      </div>


      <section className="card">

        <h2><span className="section-icon-badge section-icon-badge-accent"><span className="material-symbols-outlined" aria-hidden="true">bar_chart</span></span> Income vs Expenses Trend</h2>

        <p className="section-description">
          Your monthly income and expenses over the last {monthlySummary.length || trendsMonths} months.
        </p>

        {trendsLoading ? (

          <p className="section-description">Loading...</p>

        ) : !hasTrendData ? (

          <p className="section-description">
            No income or expenses logged yet.{" "}
            <Link to="/expenses">Add a transaction →</Link>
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
            <Link to="/ai-analysis">Run an AI Spending Analysis →</Link>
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
                  No AI spending analysis was found for{" "}
                  {!compareResult.period1.found && formatMonthLabel(compareResult.period1.month)}
                  {!compareResult.period1.found && !compareResult.period2.found && " or "}
                  {!compareResult.period2.found && formatMonthLabel(compareResult.period2.month)}
                  . Run one from AI Analysis first.
                </p>

              ) : (

                <>

                  <CompareMonths period1={compareResult.period1} period2={compareResult.period2} />

                  <button
                    type="button"
                    className="predict-button predict-button--compact compare-export-button"
                    onClick={exportComparison}
                    disabled={compareExporting}
                  >
                    {compareExporting ? "Generating..." : <><span className="material-symbols-outlined button-icon" aria-hidden="true">download</span>Export Comparison PDF</>}
                  </button>

                </>

              )

            )}

          </>

        )}

      </section>


      <section className="card">

        <h2><span className="section-icon-badge section-icon-badge-accent"><span className="material-symbols-outlined" aria-hidden="true">psychology</span></span> AI Spending Analysis History</h2>

          <p className="section-description">View all the AI analyses you've run, most recent first.</p>

          <div className="financial-history-filters">

            <select
              className="simple-select"
              value={monthFilter}
              onChange={(event) => setMonthFilter(event.target.value)}
            >
              <option value="">All Months</option>
              {availableMonths.map((month) => (
                <option key={month} value={month}>{formatMonthLabel(month)}</option>
              ))}
            </select>

          </div>

          {error && <p className="form-error">{error}</p>}

          {loading && (
            <p className="section-description">Loading...</p>
          )}

          {!loading && !error && filteredHistory.length === 0 && (

            <p className="section-description">
              {history && history.length === 0 ? (
                <>No analyses yet. <Link to="/ai-analysis">Run your first AI Spending Analysis →</Link></>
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
                    const isSelected = entry.prediction_id === selectedId;

                    return (

                      <tr
                        key={entry.prediction_id}
                        className={`financial-history-row ${isSelected ? "financial-history-row-selected" : ""}`}
                        onClick={() => setSelectedId(entry.prediction_id)}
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

        <section className="card">

          <h2><span className="section-icon-badge section-icon-badge-accent"><span className="material-symbols-outlined" aria-hidden="true">calendar_month</span></span> Selected Month Summary</h2>

          <p className="section-description">Click a row to view the detailed analysis.</p>

          {!selectedEntry ? (

            <p className="section-description">No analysis selected.</p>

          ) : (

            <>

              <div className="card-header-row financial-history-summary-title-row">

                <h3>
                  {selectedEntry.analysed_month
                    ? formatMonthLabel(selectedEntry.analysed_month)
                    : "Quick Analysis"}
                </h3>

                <span className={`status-badge ${BEHAVIOUR_META[selectedEntry.spending_behaviour]?.className || ""}`}>
                  <BehaviourIcon behaviour={selectedEntry.spending_behaviour} /> {selectedEntry.spending_behaviour}
                </span>

              </div>

              {!selectedEntry.analysed_month && (
                <p className="section-description financial-history-quick-note">
                  This analysis used amounts you entered in Quick Analysis, so it isn&apos;t linked to
                  a month&apos;s recorded expenses - only the amounts you entered are shown.
                </p>
              )}

              <ul className="metric-row-list financial-summary-columns">

                <li className="metric-row">
                  <span className="section-icon-badge section-icon-badge-success"><span className="material-symbols-outlined" aria-hidden="true">payments</span></span>
                  <span className="metric-row-label">Income</span>
                  <span className="metric-row-value">{formatCurrency(selectedEntry.Income)}</span>
                </li>

                {selectedMonthSummary && (
                <li className="metric-row">
                  <span className="section-icon-badge section-icon-badge-warning"><span className="material-symbols-outlined" aria-hidden="true">receipt_long</span></span>
                  <span className="metric-row-label">Expenses</span>
                  <span className="metric-row-value">
                    {selectedMonthSummary ? formatCurrency(selectedMonthSummary.total_expenses) : "—"}
                  </span>
                </li>
                )}

                {selectedMonthSummary && (
                <li className="metric-row">
                  <span className="section-icon-badge section-icon-badge-accent"><span className="material-symbols-outlined" aria-hidden="true">account_balance_wallet</span></span>
                  <span className="metric-row-label">Net Cash Flow</span>
                  <span className={`metric-row-value ${
                    selectedMonthSummary
                      ? (selectedMonthSummary.net < 0 ? "status-danger" : "value-positive")
                      : ""
                  }`}>
                    {selectedMonthSummary ? formatCurrency(selectedMonthSummary.net) : "—"}
                  </span>
                </li>
                )}

                {selectedMonthSummary && (
                <li className="metric-row">
                  <span className="section-icon-badge section-icon-badge-warning"><span className="material-symbols-outlined" aria-hidden="true">savings</span></span>
                  <span className="metric-row-label">Saved to Goals</span>
                  <span className="metric-row-value">
                    {selectedMonthSummary ? formatCurrency(selectedMonthSummary.saved_to_goals) : "—"}
                  </span>
                </li>
                )}

                <li className="metric-row">
                  <span className="section-icon-badge section-icon-badge-accent"><span className="material-symbols-outlined" aria-hidden="true">flag</span></span>
                  <span className="metric-row-label">Desired Savings</span>
                  <span className="metric-row-value">{formatCurrency(selectedEntry.Desired_Savings)}</span>
                </li>

                <li className="metric-row">
                  <span className="section-icon-badge section-icon-badge-success"><span className="material-symbols-outlined" aria-hidden="true">trending_up</span></span>
                  <span className="metric-row-label">Savings Rate</span>
                  <span className="metric-row-value">
                    {selectedSavingsRate !== null ? formatPercent1(selectedSavingsRate) : "—"}
                  </span>
                </li>

                {selectedExpenseRatio !== null && (
                <li className="metric-row">
                  <span className="section-icon-badge section-icon-badge-warning"><span className="material-symbols-outlined" aria-hidden="true">trending_down</span></span>
                  <span className="metric-row-label">Expense Ratio</span>
                  <span className="metric-row-value">
                    {selectedExpenseRatio !== null ? formatPercent1(selectedExpenseRatio) : "—"}
                  </span>
                </li>
                )}

              </ul>

              <Link
                to={`/financial-history/${selectedEntry.prediction_id}`}
                className="predict-button financial-history-view-full-button"
              >
                <span className="material-symbols-outlined button-icon" aria-hidden="true">description</span>View Full Analysis
              </Link>

            </>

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
