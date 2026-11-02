import { useState } from "react";

import { API_BASE } from "../api";


// The two PDF reports - each for something people actually do with it
const REPORT_TYPES = [
  {
    key: "spending",
    icon: "account_balance_wallet",
    label: "Spending & Budget Report",
    useFor: "Track your money or share it with family",
    includes: "Income, expenses and net cash flow, spending by category, and each budget vs what you actually spent."
  },
  {
    key: "analysis",
    icon: "analytics",
    label: "Spending Analysis Report",
    useFor: "Keep a record of your analysis results",
    includes: "For each month: your spending behaviour and confidence, why (SHAP plot and plain words), and your top recommendations."
  }
];

// Raw data for Excel / backup, as three simple choices. Each choice
// can cover more than one data set (parts), each saved as its own CSV
// file inside one ZIP download.
const CSV_GROUPS = [
  {
    key: "transactions",
    label: "Transactions",
    description: "Every income and expense record: date, type, category, amount and description.",
    parts: ["transactions"]
  },
  {
    key: "analyses",
    label: "Spending Analyses",
    description: "Each analysis result with its ratios, probabilities and recommendations.",
    parts: ["financial_analysis", "recommendations"]
  },
  {
    key: "plans",
    label: "Budgets and Savings Goals",
    description: "Monthly budget limits and spending, plus your goals and every contribution.",
    parts: ["budgets", "savings_goals"]
  }
];

const todayMonthStr = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
};

const shiftMonthStr = (monthStr, delta) => {
  const [year, month] = monthStr.split("-").map(Number);
  const date = new Date(year, month - 1 + delta, 1);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
};


// Period is independent from Compare Periods / Financial History's own
// "Last N Months" trend selector - this modal owns its own period
// choice, since a saved/shared report doesn't need to match whatever
// range the page happens to be showing right now.
function ExportReportModal({ userId, onClose }) {

  const [periodMode, setPeriodMode] = useState("last_6");
  const [customFrom, setCustomFrom] = useState(shiftMonthStr(todayMonthStr(), -2));
  const [customTo, setCustomTo] = useState(todayMonthStr());

  const [reportType, setReportType] = useState("spending");
  const [includeTransactions, setIncludeTransactions] = useState(false);
  // "pdf" (report) or "csv" (raw data) - one export pop-up for both
  const [format, setFormat] = useState("pdf");
  const [csvGroups, setCsvGroups] = useState({
    transactions: true,
    analyses: true,
    plans: false
  });
  const selectedCsvGroups = CSV_GROUPS
    .filter((group) => csvGroups[group.key])
    .flatMap((group) => group.parts);

  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState("");

  const customRangeInvalid = periodMode === "custom" &&
    (!customFrom || !customTo || customFrom > customTo);

  const periodQuery = () => (periodMode === "custom"
    ? `from_month=${customFrom}&to_month=${customTo}`
    : `months=${{ this_month: 1, last_3: 3, last_6: 6 }[periodMode]}`);

  const downloadBlob = (blob, filename) => {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const handleCsvExport = async () => {

    setGenerating(true);
    setError("");

    try {

      const response = await fetch(
        `${API_BASE}/export/data?user_id=${userId}&groups=${selectedCsvGroups.join(",")}&${periodQuery()}`
      );

      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error || "Export failed.");
      }

      downloadBlob(await response.blob(), `Finlytics_Data_${new Date().toISOString().slice(0, 10)}.zip`);
      onClose();

    }

    catch (err) {

      setError(err.message);

    }

    finally {

      setGenerating(false);

    }

  };

  const handleGenerate = async () => {

    if (format === "csv") {
      handleCsvExport();
      return;
    }

    if (customRangeInvalid) return;

    setGenerating(true);
    setError("");

    try {

      const periodParams = periodMode === "custom"
        ? `from_month=${customFrom}&to_month=${customTo}`
        : `months=${{ this_month: 1, last_3: 3, last_6: 6 }[periodMode]}`;

      const response = await fetch(
        `${API_BASE}/export/report?user_id=${userId}&type=${reportType}&${periodParams}`
        + (reportType === "spending" && includeTransactions ? "&include_transactions=1" : "")
      );

      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error || "Report generation failed.");
      }

      const blob = await response.blob();
      const url = URL.createObjectURL(blob);

      const link = document.createElement("a");
      link.href = url;
      link.download = `Finlytics_${reportType === "analysis" ? "Spending_Analysis" : "Spending_Budget"}_Report_${new Date().toISOString().slice(0, 10)}.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();

      URL.revokeObjectURL(url);

      onClose();

    }

    catch (err) {

      setError(err.message);

    }

    finally {

      setGenerating(false);

    }

  };

  return (

    <div className="modal-overlay" onClick={onClose}>

      <div className="modal-card modal-card-wide" onClick={(event) => event.stopPropagation()}>

        <h3>
          <span className="section-icon-badge section-icon-badge-accent">
            <span className="material-symbols-outlined" aria-hidden="true">description</span>
          </span>
          Export
        </h3>

        <p className="section-description">
          {format === "pdf"
            ? "A ready-made report to read, print or share."
            : "Your raw records as spreadsheet files, to open in Excel or keep as a backup."}
        </p>

        <div className="transaction-type-tabs export-format-tabs">

          <button
            type="button"
            className={`transaction-type-tab ${format === "pdf" ? "transaction-type-tab-active" : ""}`}
            onClick={() => setFormat("pdf")}
          >
            PDF Report
          </button>

          <button
            type="button"
            className={`transaction-type-tab ${format === "csv" ? "transaction-type-tab-active" : ""}`}
            onClick={() => setFormat("csv")}
          >
            Excel (CSV) Data
          </button>

        </div>

        <p className="export-report-subheading">Period</p>

        <div className="export-report-period-options">

          {[
            { key: "this_month", label: "This Month" },
            { key: "last_3", label: "Last 3 Months" },
            { key: "last_6", label: "Last 6 Months" },
            { key: "custom", label: "Custom" }
          ].map((option) => (

            <label className="export-report-period-radio" key={option.key}>
              <input
                type="radio"
                name="export_report_period"
                checked={periodMode === option.key}
                onChange={() => setPeriodMode(option.key)}
              />
              {option.label}
            </label>

          ))}

        </div>

        {periodMode === "custom" && (

          <div className="export-report-custom-range">

            <div className="form-group">
              <label htmlFor="export_report_from">From</label>
              <input
                id="export_report_from"
                type="month"
                value={customFrom}
                max={todayMonthStr()}
                onChange={(event) => setCustomFrom(event.target.value)}
              />
            </div>

            <div className="form-group">
              <label htmlFor="export_report_to">To</label>
              <input
                id="export_report_to"
                type="month"
                value={customTo}
                max={todayMonthStr()}
                onChange={(event) => setCustomTo(event.target.value)}
              />
            </div>

          </div>

        )}

        {customRangeInvalid && (
          <p className="form-error">Pick a "From" month that isn't after "To".</p>
        )}

        {format === "pdf" ? (

          <>

        <p className="export-report-subheading">Report</p>

        <div className="export-report-type-list">

          {REPORT_TYPES.map((type) => (

            <label
              className={`export-report-type ${reportType === type.key ? "export-report-type-active" : ""}`}
              key={type.key}
            >

              <input
                type="radio"
                name="export_report_type"
                checked={reportType === type.key}
                onChange={() => setReportType(type.key)}
              />

              <span className="section-icon-badge section-icon-badge-accent">
                <span className="material-symbols-outlined" aria-hidden="true">{type.icon}</span>
              </span>

              <span className="export-report-type-text">
                <span className="export-report-type-title">{type.label}</span>
                <span className="export-report-type-use">{type.useFor}</span>
                <span className="export-report-type-includes">{type.includes}</span>
              </span>

            </label>

          ))}

        </div>

        {reportType === "spending" && (
          <label className="paid-from-savings-toggle export-include-transactions">
            <input
              type="checkbox"
              checked={includeTransactions}
              onChange={(event) => setIncludeTransactions(event.target.checked)}
            />
            <span>Also include the full list of transactions</span>
          </label>
        )}

          </>

        ) : (

          <>

        <p className="export-report-subheading">What to include</p>

        <p className="form-hint export-csv-hint">
          Only records in the period above are included. Everything you choose is saved as
          CSV files (open them in Excel) inside one ZIP download.
        </p>

        {CSV_GROUPS.map((group) => (

          <label className="export-data-checkbox-row" key={group.key}>

            <input
              type="checkbox"
              checked={csvGroups[group.key]}
              onChange={() => setCsvGroups((current) => ({ ...current, [group.key]: !current[group.key] }))}
            />

            <span>
              <span className="export-data-checkbox-title">{group.label}</span>
              <p className="export-data-checkbox-desc">{group.description}</p>
            </span>

          </label>

        ))}

          </>

        )}

        {error && <p className="form-error">{error}</p>}

        <div className="modal-actions">

          <button
            type="button"
            className="predict-button secondary-button"
            onClick={onClose}
            disabled={generating}
          >
            Cancel
          </button>

          <button
            type="button"
            className="predict-button"
            onClick={handleGenerate}
            disabled={generating || (format === "pdf"
              ? customRangeInvalid
              : selectedCsvGroups.length === 0 || customRangeInvalid)}
          >
            {generating ? "Generating..." : <><span className="material-symbols-outlined button-icon" aria-hidden="true">download</span>{format === "pdf" ? "Export PDF" : "Download CSV"}</>}
          </button>

        </div>

      </div>

    </div>

  );

}

export default ExportReportModal;
