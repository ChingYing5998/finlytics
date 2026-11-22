import { formatMonthLabel, planMonthOptions } from "../pages/aiAnalysisShared";


// "Apply this plan to: this month / next month" - used by Apply to Budget on the Suggested
// Financial Plan (RecommendationsBody).

function PlanMonthPicker({ value, onChange, disabled = false }) {

  const { thisMonth, nextMonth } = planMonthOptions();

  const options = [
    { key: thisMonth, label: formatMonthLabel(thisMonth), hint: "This month" },
    { key: nextMonth, label: formatMonthLabel(nextMonth), hint: "Next month" }
  ];

  return (

    <fieldset className="plan-month-picker" disabled={disabled}>

      <legend>Apply this plan to:</legend>

      <div className="plan-month-options">
        {options.map((option) => (
          <label
            key={option.key}
            className={`plan-month-option ${value === option.key ? "plan-month-option-selected" : ""}`}
          >
            <input
              type="radio"
              name="plan-month"
              value={option.key}
              checked={value === option.key}
              onChange={() => onChange(option.key)}
            />
            <span className="plan-month-label">{option.label}</span>
            <span className="plan-month-hint">{option.hint}</span>
          </label>
        ))}
      </div>

    </fieldset>

  );

}

export default PlanMonthPicker;
