import { useState } from "react";

import { API_BASE } from "../api";


const REPORT_GROUPS = [
  {
    key: "financial_summary",
    label: "Financial Summary",
    description: "Total income, total expenses, and net cash flow for the period."
  },
  {
    key: "spending_by_category",
    label: "Spending by Category",
    description: "How your expenses break down by category, with each category's share of the total."
  },
  {
    // One short block in the PDF: result, why (SHAP) and what to do
    key: "ai_spending_analysis",
    label: "AI Spending Analysis",
    description: "For each month in the period, its latest analysis: result and confidence, why (SHAP plot and plain words), and its recommendations."
  },
  {
    key: "transaction_details",
    label: "Transaction Details",
    description: "Optional - the full list of individual income and expense transactions."
  }
];

// Raw data for Excel / backup (one CSV file per choice, in a ZIP)
const CSV_GROUPS = [
  { key: "transactions", label: "Transactions", description: "Every income and expense record: date, type, category, amount and description." },
  { key: "financial_analysis", label: "AI Analyses", description: "Every analysis: behaviour, ratios and prediction probabilities." },
  { key: "recommendations", label: "Recommendations", description: "The recommendations from each analysis." },
  { key: "budgets", label: "Budgets", description: "Monthly budget limits and how much was spent." },
  { key: "savings_goals", label: "Savings Goals", description: "Your goals and every contribution." }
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

  const [groups, setGroups] = useState({
    financial_summary: true,
    spending_by_category: true,
    ai_spending_analysis: true,
    transaction_details: false
  });
  // "pdf" (report), "csv" (raw data) or "compare" (two months side by
  // side) - one export pop-up for all three
  const [format, setFormat] = useState("pdf");
  const [compareMonth1, setCompareMonth1] = useState(shiftMonthStr(todayMonthStr(), -1));
  const [compareMonth2, setCompareMonth2] = useState(todayMonthStr());
  const [csvGroups, setCsvGroups] = useState({
    transactions: true,
    financial_analysis: true,
    recommendations: true,
    budgets: false,
    savings_goals: false
  });
  const selectedCsvGroups = Object.keys(csvGroups).filter((key) => csvGroups[key]);

  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState("");

  const toggleGroup = (key) => {
    setGroups((current) => ({ ...current, [key]: !current[key] }));
  };

  const selectedGroups = Object.keys(groups).filter((key) => groups[key]);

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

  const handleCompareExport = async () => {

    setGenerating(true);
    setError("");

    try {

      // Older month first, so the PDF reads "September vs October"
      const [first, second] = [compareMonth1, compareMonth2].sort();

      const response = await fetch(
        `${API_BASE}/export/comparison?user_id=${userId}&month1=${first}&month2=${second}`
      );

      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error || "Comparison report failed.");
      }

      downloadBlob(await response.blob(), `Finlytics_Comparison_${first}_vs_${second}.pdf`);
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

    if (format === "compare") {
      handleCompareExport();
      return;
    }

    if (selectedGroups.length === 0 || customRangeInvalid) return;

    setGenerating(true);
    setError("");

    try {

      const periodParams = periodMode === "custom"
        ? `from_month=${customFrom}&to_month=${customTo}`
        : `months=${{ this_month: 1, last_3: 3, last_6: 6 }[periodMode]}`;

      const response = await fetch(
        `${API_BASE}/export/report?user_id=${userId}&groups=${selectedGroups.join(",")}&${periodParams}`
      );

      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error || "Report generation failed.");
      }

      const blob = await response.blob();
      const url = URL.createObjectURL(blob);

      const link = document.createElement("a");
      link.href = url;
      link.download = `Finlytics_Report_${new Date().toISOString().slice(0, 10)}.pdf`;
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
            : format === "compare"
              ? "Two months side by side - what changed, ready to print."
              : "Your raw records as spreadsheet files - to open in Excel or keep as a backup."}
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

          <button
            type="button"
            className={`transaction-type-tab ${format === "compare" ? "transaction-type-tab-active" : ""}`}
            onClick={() => setFormat("compare")}
          >
            Compare Months
          </button>

        </div>

        {format === "compare" ? (

          <>

            <p className="export-report-subheading">Months to compare</p>

            <div className="export-report-custom-range">

              <div className="form-group">
                <label htmlFor="export_compare_1">Month</label>
                <input
                  id="export_compare_1"
                  type="month"
                  value={compareMonth1}
                  max={todayMonthStr()}
                  onChange={(event) => setCompareMonth1(event.target.value)}
                />
              </div>

              <div className="form-group">
                <label htmlFor="export_compare_2">Compared with</label>
                <input
                  id="export_compare_2"
                  type="month"
                  value={compareMonth2}
                  max={todayMonthStr()}
                  onChange={(event) => setCompareMonth2(event.target.value)}
                />
              </div>

            </div>

            {compareMonth1 === compareMonth2 && (
              <p className="form-error">Choose two different months.</p>
            )}

            <p className="form-hint">
              The PDF shows what changed between the two months: your spending behaviour, where your
              money went (needs, wants, saving), unnecessary spending and the AI ratios. Each month uses
              its latest AI analysis.
            </p>

          </>

        ) : (

          <>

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

          </>

        )}

        {format === "compare" ? null : format === "pdf" ? (

          <>

        <p className="export-report-subheading">Sections</p>

        {REPORT_GROUPS.map((group) => (

          <label className="export-data-checkbox-row" key={group.key}>

            <input
              type="checkbox"
              checked={groups[group.key]}
              onChange={() => toggleGroup(group.key)}
            />

            <span>
              <span className="export-data-checkbox-title">{group.label}</span>
              <p className="export-data-checkbox-desc">{group.description}</p>
            </span>

          </label>

        ))}


          </>

        ) : (

          <>

        <p className="export-report-subheading">What to include</p>

        <p className="form-hint export-csv-hint">
          Only records in the period above are included. Each choice becomes its own CSV file
          inside one ZIP download.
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
            disabled={generating || (format === "compare"
              ? !compareMonth1 || !compareMonth2 || compareMonth1 === compareMonth2
              : format === "pdf"
                ? selectedGroups.length === 0 || customRangeInvalid
                : selectedCsvGroups.length === 0 || customRangeInvalid)}
          >
            {generating ? "Generating..." : <><span className="material-symbols-outlined button-icon" aria-hidden="true">download</span>{format === "csv" ? "Download CSV" : "Export PDF"}</>}
          </button>

        </div>

      </div>

    </div>

  );

}

export default ExportReportModal;
