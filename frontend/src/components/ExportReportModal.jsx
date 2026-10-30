import { useEffect, useState } from "react";

import { API_BASE, apiRequest } from "../api";
import { formatMonthLabel } from "../pages/aiAnalysisShared";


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
    description: "The analysis you choose below: its result and confidence, why (SHAP explanation in plain words), and its top recommendations."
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
  // "pdf" (report) or "csv" (raw data) - one export pop-up for both
  const [format, setFormat] = useState("pdf");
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

  // Every saved analysis (monthly and Quick Analysis), so the user can
  // choose which one goes into the AI Spending Analysis section
  const [analyses, setAnalyses] = useState([]);
  const [chosenAnalysisId, setChosenAnalysisId] = useState("");

  useEffect(() => {
    apiRequest(`/financial-history?user_id=${userId}`)
      .then((data) => setAnalyses([...(data.history || [])].reverse()))
      .catch(() => setAnalyses([]));
  }, [userId]);

  const toggleGroup = (key) => {
    setGroups((current) => ({ ...current, [key]: !current[key] }));
  };

  const selectedGroups = Object.keys(groups).filter((key) => groups[key]);

  const customRangeInvalid = periodMode === "custom" &&
    (!customFrom || !customTo || customFrom > customTo);

  // Months in the chosen period, oldest first (same rule as the backend)
  const periodMonths = (() => {
    if (periodMode === "custom") {
      if (customRangeInvalid) return [];
      const list = [];
      for (let month = customFrom; month <= customTo; month = shiftMonthStr(month, 1)) list.push(month);
      return list;
    }
    const count = { this_month: 1, last_3: 3, last_6: 6 }[periodMode];
    return Array.from({ length: count }, (_, i) => shiftMonthStr(todayMonthStr(), i - count + 1));
  })();

  // Analyses in the period: monthly ones for a month in it, Quick
  // Analysis ones run during it (newest first)
  const periodAnalyses = analyses.filter((entry) =>
    periodMonths.includes(entry.analysed_month || (entry.created_at || "").slice(0, 7))
  );

  const runTimeLabel = (entry) => new Date(entry.created_at).toLocaleString(undefined, {
    day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit"
  });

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

    if (selectedGroups.length === 0 || customRangeInvalid) return;

    setGenerating(true);
    setError("");

    try {

      const periodParams = periodMode === "custom"
        ? `from_month=${customFrom}&to_month=${customTo}`
        : `months=${{ this_month: 1, last_3: 3, last_6: 6 }[periodMode]}`;

      // Only send the chosen analysis if it's still in the period
      const chosenEntry = periodAnalyses.find((entry) => String(entry.prediction_id) === chosenAnalysisId)
        || periodAnalyses[0];
      const analysisParam = groups.ai_spending_analysis && chosenEntry
        ? `&prediction_id=${chosenEntry.prediction_id}`
        : "";

      const response = await fetch(
        `${API_BASE}/export/report?user_id=${userId}&groups=${selectedGroups.join(",")}&${periodParams}${analysisParam}`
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

        {groups.ai_spending_analysis && (

          <div className="export-analysis-picker">

            <p className="export-report-subheading">Which AI analysis to include</p>

            {periodAnalyses.length === 0 ? (

              <p className="form-hint">No analyses were run in this period.</p>

            ) : (

              <div className="export-analysis-list" role="radiogroup">

                {periodAnalyses.map((entry, index) => {

                  // The newest one is picked until the user chooses another
                  const checked = chosenAnalysisId
                    ? String(entry.prediction_id) === chosenAnalysisId
                    : index === 0;
                  const confidence = entry[`${entry.spending_behaviour}_probability`];

                  return (
                    <label className={`export-analysis-option ${checked ? "export-analysis-option-active" : ""}`} key={entry.prediction_id}>
                      <input
                        type="radio"
                        name="export_analysis"
                        checked={checked}
                        onChange={() => setChosenAnalysisId(String(entry.prediction_id))}
                      />
                      <span className="export-analysis-option-main">
                        <strong>{entry.spending_behaviour}</strong>
                        {typeof confidence === "number" && <> · {(confidence * 100).toFixed(2)}%</>}
                        <span className={`analysis-type-tag ${entry.analysed_month ? "analysis-type-tag-monthly" : "analysis-type-tag-quick"}`}>
                          {entry.analysed_month ? `Monthly - ${formatMonthLabel(entry.analysed_month)}` : "Quick Analysis"}
                        </span>
                      </span>
                      <span className="export-analysis-option-time">{runTimeLabel(entry)}</span>
                    </label>
                  );

                })}

              </div>

            )}

          </div>

        )}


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
            disabled={generating || (format === "pdf"
              ? selectedGroups.length === 0 || customRangeInvalid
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
