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
    // One choice in the form, but the report keeps its three parts
    // (analysis per month, SHAP explanation, recommendations) - the same
    // way they appear together on the AI Analysis page
    key: "ai_spending_analysis",
    label: "AI Spending Analysis",
    description: "Your spending behaviour and prediction probabilities per month, the SHAP explanation of your most recent analysis, and its personalised recommendations.",
    includes: ["ai_spending_analysis", "shap_explanation", "recommendations"]
  },
  {
    key: "transaction_details",
    label: "Transaction Details",
    description: "The full list of individual income and expense transactions."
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

  const [groups, setGroups] = useState({
    financial_summary: true,
    spending_by_category: true,
    ai_spending_analysis: true,
    transaction_details: true
  });
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState("");

  const toggleGroup = (key) => {
    setGroups((current) => ({ ...current, [key]: !current[key] }));
  };

  // The report sections each ticked choice stands for (the AI Spending
  // Analysis choice covers three of them)
  const selectedGroups = REPORT_GROUPS
    .filter((group) => groups[group.key])
    .flatMap((group) => group.includes || [group.key]);

  const customRangeInvalid = periodMode === "custom" &&
    (!customFrom || !customTo || customFrom > customTo);

  const handleGenerate = async () => {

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
          Export Financial Report
        </h3>

        <p className="section-description">
          Generate a PDF of your financial records to save or share. Select a
          report period and the sections you'd like to include.
        </p>

        <p className="export-report-subheading">Report Period</p>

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
            disabled={generating || selectedGroups.length === 0 || customRangeInvalid}
          >
            {generating ? "Generating..." : <><span className="material-symbols-outlined button-icon" aria-hidden="true">download</span>Export PDF</>}
          </button>

        </div>

      </div>

    </div>

  );

}

export default ExportReportModal;
