import { BEHAVIOUR_META, formatMonthLabel } from "../pages/aiAnalysisShared";
import BehaviourIcon from "./BehaviourIcon";

const BEHAVIOUR_DESCRIPTIONS = {
  Healthy: "You are generally managing your spending well. Keep up your good financial habits!",
  Moderate: "Your spending is reasonable, but there's room to tighten a few areas.",
  Unhealthy: "Your spending pattern may need attention - see the recommendations below."
};

const formatGeneratedAt = (isoString) => {

  const date = isoString ? new Date(isoString) : new Date();

  if (Number.isNaN(date.getTime())) return "";

  return date.toLocaleDateString(undefined, {
    day: "2-digit", month: "short", year: "numeric"
  }) + ", " + date.toLocaleTimeString(undefined, {
    hour: "2-digit", minute: "2-digit"
  });

};


// Shared by AIAnalysis (AnalysisSummary) and Recommendations, so the
// behaviour classification + analysis period always read identically
// in both places, side by side, instead of two separate headers.
function AnalysisPeriodHeader({ result, month }) {

  const behaviourMeta = BEHAVIOUR_META[result.spending_behaviour];

  return (

    <div className="analysis-header-row">

      <div className={`behaviour-banner analysis-behaviour-banner ${behaviourMeta.className}`}>

        <p className="analysis-behaviour-label"><BehaviourIcon behaviour={result.spending_behaviour} /> Your Spending Behaviour</p>

        <p className="analysis-behaviour-value">{result.spending_behaviour}</p>

        <p className="behaviour-banner-caption">
          {BEHAVIOUR_DESCRIPTIONS[result.spending_behaviour]}
        </p>

      </div>

      <div className="analysis-period-card">

        <p className="analysis-period-label">
          <span className="section-icon-badge section-icon-badge-accent"><span className="material-symbols-outlined" aria-hidden="true">calendar_month</span></span>
          Analysis Period
        </p>

        <p className="analysis-period-month">{formatMonthLabel(month)}</p>

        <p className="analysis-period-generated">
          Generated on {formatGeneratedAt(result.created_at)}
        </p>

      </div>

    </div>

  );

}

export default AnalysisPeriodHeader;
