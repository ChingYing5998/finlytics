import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";

import { apiRequest, API_BASE } from "../api";
import { useAuth } from "../context/useAuth";
import { BEHAVIOUR_META, formatCurrency, formatPercent1, formatMonthLabel } from "./aiAnalysisShared";
import IncomeExpensesChart from "../components/IncomeExpensesChart";
import ExportReportModal from "../components/ExportReportModal";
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

// A single Compare Periods table row's Change cell - "better/worse"
// only applies to metrics with a clear direction (Income up, Expenses
// down); Essential Spending Ratio has no inherent good direction, so
// higherIsBetter stays null and it renders as a plain signed delta.
const CompareChange = ({ value1, value2, fmt, higherIsBetter = null }) => {

  const delta = value2 - value1;

  if (Math.abs(delta) < 1e-9) {
    return <span className="compare-change-same">No change</span>;
  }

  const isUp = delta > 0;

  if (higherIsBetter === null) {
    return <span className="compare-change-same">{isUp ? "+" : "-"}{fmt(Math.abs(delta))}</span>;
  }

  const isBetter = isUp === higherIsBetter;

  return (
    <span className={`trend-badge ${isBetter ? "trend-badge-up" : "trend-badge-down"}`}>
      {isUp ? "▲" : "▼"} {fmt(Math.abs(delta))}
    </span>
  );

};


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
              📄 Export Report
            </button>

          </div>

        </div>

      </div>


      <section className="card">

        <h2><span className="section-icon-badge section-icon-badge-accent">📈</span> Income vs Expenses Trend</h2>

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

        <h2><span className="section-icon-badge section-icon-badge-accent">⚖️</span> Compare Periods</h2>

        <p className="section-description">
          See how your financial performance changed between two analysed months.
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

                  <div className="table-scroll-wrap">

                    <table className="data-table compare-periods-table">

                      <thead>
                        <tr>
                          <th>Indicator</th>
                          <th>{formatMonthLabel(compareResult.period1.month)}</th>
                          <th>{formatMonthLabel(compareResult.period2.month)}</th>
                          <th>Change</th>
                        </tr>
                      </thead>

                      <tbody>

                        <tr>
                          <td>Income</td>
                          <td>{formatCurrency(compareResult.period1.income)}</td>
                          <td>{formatCurrency(compareResult.period2.income)}</td>
                          <td>
                            <CompareChange
                              value1={compareResult.period1.income}
                              value2={compareResult.period2.income}
                              fmt={formatCurrency}
                              higherIsBetter
                            />
                          </td>
                        </tr>

                        <tr>
                          <td>Expenses</td>
                          <td>{formatCurrency(compareResult.period1.total_expenses)}</td>
                          <td>{formatCurrency(compareResult.period2.total_expenses)}</td>
                          <td>
                            <CompareChange
                              value1={compareResult.period1.total_expenses}
                              value2={compareResult.period2.total_expenses}
                              fmt={formatCurrency}
                              higherIsBetter={false}
                            />
                          </td>
                        </tr>

                        <tr>
                          <td>Savings Rate</td>
                          <td>{formatPercent1(compareResult.period1.savings_rate)}</td>
                          <td>{formatPercent1(compareResult.period2.savings_rate)}</td>
                          <td>
                            <CompareChange
                              value1={compareResult.period1.savings_rate}
                              value2={compareResult.period2.savings_rate}
                              fmt={formatPercent1}
                              higherIsBetter
                            />
                          </td>
                        </tr>

                        <tr>
                          <td>Expense Ratio</td>
                          <td>{formatPercent1(compareResult.period1.expense_ratio)}</td>
                          <td>{formatPercent1(compareResult.period2.expense_ratio)}</td>
                          <td>
                            <CompareChange
                              value1={compareResult.period1.expense_ratio}
                              value2={compareResult.period2.expense_ratio}
                              fmt={formatPercent1}
                              higherIsBetter={false}
                            />
                          </td>
                        </tr>

                        <tr>
                          <td>Essential Spending Ratio</td>
                          <td>{formatPercent1(compareResult.period1.essential_spending_ratio)}</td>
                          <td>{formatPercent1(compareResult.period2.essential_spending_ratio)}</td>
                          <td>
                            <CompareChange
                              value1={compareResult.period1.essential_spending_ratio}
                              value2={compareResult.period2.essential_spending_ratio}
                              fmt={formatPercent1}
                            />
                          </td>
                        </tr>

                        <tr>
                          <td>Behaviour</td>
                          <td>
                            <span className={`status-badge ${BEHAVIOUR_META[compareResult.period1.spending_behaviour]?.className || ""}`}>
                              {BEHAVIOUR_META[compareResult.period1.spending_behaviour]?.icon} {compareResult.period1.spending_behaviour}
                            </span>
                          </td>
                          <td>
                            <span className={`status-badge ${BEHAVIOUR_META[compareResult.period2.spending_behaviour]?.className || ""}`}>
                              {BEHAVIOUR_META[compareResult.period2.spending_behaviour]?.icon} {compareResult.period2.spending_behaviour}
                            </span>
                          </td>
                          <td>
                            {compareResult.period1.spending_behaviour === compareResult.period2.spending_behaviour
                              ? <span className="compare-change-same">Same</span>
                              : <span className="financial-history-latest-tag">Changed</span>}
                          </td>
                        </tr>

                      </tbody>

                    </table>

                  </div>

                  <button
                    type="button"
                    className="predict-button predict-button--compact compare-export-button"
                    onClick={exportComparison}
                    disabled={compareExporting}
                  >
                    {compareExporting ? "Generating..." : "📄 Export Comparison PDF"}
                  </button>

                </>

              )

            )}

          </>

        )}

      </section>


      <section className="card">

        <h2><span className="section-icon-badge section-icon-badge-accent">🤖</span> AI Spending Analysis History</h2>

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
                            {meta?.icon} {entry.spending_behaviour}
                          </span>
                        </td>

                        <td>{formatPercent1(confidence)}</td>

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

          <h2><span className="section-icon-badge section-icon-badge-accent">📅</span> Selected Month Summary</h2>

          <p className="section-description">Click a row to view the detailed analysis.</p>

          {!selectedEntry ? (

            <p className="section-description">No analysis selected.</p>

          ) : (

            <>

              <div className="card-header-row financial-history-summary-title-row">

                <h3>
                  {selectedEntry.analysed_month
                    ? formatMonthLabel(selectedEntry.analysed_month)
                    : "—"}
                </h3>

                <span className={`status-badge ${BEHAVIOUR_META[selectedEntry.spending_behaviour]?.className || ""}`}>
                  {BEHAVIOUR_META[selectedEntry.spending_behaviour]?.icon} {selectedEntry.spending_behaviour}
                </span>

              </div>

              <ul className="metric-row-list financial-summary-columns">

                <li className="metric-row">
                  <span className="section-icon-badge section-icon-badge-success">💰</span>
                  <span className="metric-row-label">Income</span>
                  <span className="metric-row-value">{formatCurrency(selectedEntry.Income)}</span>
                </li>

                <li className="metric-row">
                  <span className="section-icon-badge section-icon-badge-warning">🧾</span>
                  <span className="metric-row-label">Expenses</span>
                  <span className="metric-row-value">
                    {selectedMonthSummary ? formatCurrency(selectedMonthSummary.total_expenses) : "—"}
                  </span>
                </li>

                <li className="metric-row">
                  <span className="section-icon-badge section-icon-badge-accent">📊</span>
                  <span className="metric-row-label">Net Cash Flow</span>
                  <span className={`metric-row-value ${
                    selectedMonthSummary
                      ? (selectedMonthSummary.net < 0 ? "status-danger" : "value-positive")
                      : ""
                  }`}>
                    {selectedMonthSummary ? formatCurrency(selectedMonthSummary.net) : "—"}
                  </span>
                </li>

                <li className="metric-row">
                  <span className="section-icon-badge section-icon-badge-warning">🪙</span>
                  <span className="metric-row-label">Saved to Goals</span>
                  <span className="metric-row-value">
                    {selectedMonthSummary ? formatCurrency(selectedMonthSummary.saved_to_goals) : "—"}
                  </span>
                </li>

                <li className="metric-row">
                  <span className="section-icon-badge section-icon-badge-accent">🎯</span>
                  <span className="metric-row-label">Desired Savings</span>
                  <span className="metric-row-value">{formatCurrency(selectedEntry.Desired_Savings)}</span>
                </li>

                <li className="metric-row">
                  <span className="section-icon-badge section-icon-badge-success">📈</span>
                  <span className="metric-row-label">Savings Rate</span>
                  <span className="metric-row-value">
                    {selectedSavingsRate !== null ? formatPercent1(selectedSavingsRate) : "—"}
                  </span>
                </li>

                <li className="metric-row">
                  <span className="section-icon-badge section-icon-badge-warning">📉</span>
                  <span className="metric-row-label">Expense Ratio</span>
                  <span className="metric-row-value">
                    {selectedExpenseRatio !== null ? formatPercent1(selectedExpenseRatio) : "—"}
                  </span>
                </li>

              </ul>

              <Link
                to={`/financial-history/${selectedEntry.prediction_id}`}
                className="predict-button financial-history-view-full-button"
              >
                📄 View Full Analysis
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
