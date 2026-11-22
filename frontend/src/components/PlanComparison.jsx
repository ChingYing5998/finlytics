import { BEHAVIOUR_META } from "../pages/aiAnalysisShared";
import BehaviourIcon from "./BehaviourIcon";


// "If You Follow the Suggested Plan" on the Quick Analysis pages: the model's result for the
// user's own amounts next to its result for the suggested plan, kept simple for first-time users -
// the answer first, one chart, then what changes.

const GROUPS = ["Healthy", "Moderate", "Unhealthy"];

const GROUP_CLASS = {
  Healthy: "plan-chart-seg-healthy",
  Moderate: "plan-chart-seg-moderate",
  Unhealthy: "plan-chart-seg-unhealthy"
};

const FEATURE_KEYS = {
  C: { expense: "Expense_Ratio", essential: "Essential_Spending_Ratio" },
  E: { expense: "Expense_Ratio_All", essential: "Essential_Spending_Ratio_All" }
};

const percent = (value) => `${(value * 100).toFixed(1)}%`;

// Segments narrower than this don't have room for a label; the legend and the hover tooltip still
// name them.
const LABEL_MIN_SHARE = 0.18;


function ProbabilityBar({ label, probabilities }) {

  return (

    <div className="plan-chart-row">

      <span className="plan-chart-row-label">{label}</span>

      <div className="plan-chart-bar">

        {GROUPS.map((group) => {

          const share = probabilities[group] ?? 0;

          return (
            <div
              key={group}
              className={`plan-chart-seg ${GROUP_CLASS[group]}`}
              style={{ width: `${share * 100}%` }}
              title={`${group}: ${percent(share)}`}
            >
              {share >= LABEL_MIN_SHARE && `${group} ${percent(share)}`}
            </div>
          );

        })}

      </div>

    </div>

  );

}


function ChangeBox({ icon, label, before, after, betterWhenHigher, sameNote }) {

  const diff = after - before;
  const same = Math.abs(diff) < 0.0005;
  const better = betterWhenHigher ? diff > 0 : diff < 0;

  return (

    <div className="plan-change-box">
      <span className="plan-change-label"><span className="material-symbols-outlined inline-icon" aria-hidden="true">{icon}</span> {label}</span>
      <span className="plan-change-value">{percent(before)} → {percent(after)}</span>
      <span className={`plan-change-note ${same ? "" : better ? "plan-change-note-good" : "plan-change-note-bad"}`}>
        {same ? sameNote : `${diff > 0 ? "▲" : "▼"} ${percent(Math.abs(diff))}`}
      </span>
    </div>

  );

}


function PlanComparison({ before, after, featureSet = "C" }) {

  const keys = FEATURE_KEYS[featureSet];
  const changed = before.spending_behaviour !== after.spending_behaviour;

  // "Closer" only when the chance of a better result went up: Healthy counts fully and Moderate
  // half, so a shift from Unhealthy to Moderate or Healthy raises it, and a higher Unhealthy
  // lowers it.
  const betterScore = (probabilities) => (probabilities.Healthy ?? 0) + 0.5 * (probabilities.Moderate ?? 0);
  const movedCloser = betterScore(after.probabilities) > betterScore(before.probabilities);

  return (

    <section className="card">

      <h2>
        <span className="section-icon-badge section-icon-badge-accent">
          <span className="material-symbols-outlined" aria-hidden="true">compare_arrows</span>
        </span>
        If You Follow the Suggested Plan
      </h2>

      <div className={`plan-answer ${changed ? "plan-answer-changed" : ""}`}>
        <span className={`status-badge ${BEHAVIOUR_META[before.spending_behaviour]?.className || ""}`}><BehaviourIcon behaviour={before.spending_behaviour} /> {before.spending_behaviour}</span>
        <span className="plan-answer-arrow">→</span>
        <span className={`status-badge ${BEHAVIOUR_META[after.spending_behaviour]?.className || ""}`}><BehaviourIcon behaviour={after.spending_behaviour} /> {after.spending_behaviour}</span>
        <span>
          {changed
            ? <>Your spending behaviour would become <strong>{after.spending_behaviour}</strong>.</>
            : movedCloser
              ? <>Your spending behaviour would stay <strong>{after.spending_behaviour}</strong>, but the chart shows how much closer the plan moves you to a better result.</>
              : <>Your spending behaviour would stay <strong>{after.spending_behaviour}</strong>. The plan improves your saving and spending, but not enough to change the result yet, so try cutting a little more.</>
          }
        </span>
      </div>

      <p className="plan-chart-title">Chance of each result</p>
      <p className="section-description">How sure the model is, now and after the plan.</p>

      <ProbabilityBar label="Now" probabilities={before.probabilities} />
      <ProbabilityBar label="With the plan" probabilities={after.probabilities} />

      <div className="plan-chart-legend">
        {GROUPS.map((group) => (
          <span key={group}><i className={GROUP_CLASS[group]} />{group}</span>
        ))}
      </div>

      <p className="plan-chart-title">What changes</p>

      <div className="plan-change-grid">
        <ChangeBox
          icon="savings" label="You save"
          before={before.features.Savings_Rate} after={after.features.Savings_Rate}
          betterWhenHigher sameNote="no change"
        />
        <ChangeBox
          icon="receipt_long" label="You spend"
          before={before.features[keys.expense]} after={after.features[keys.expense]}
          betterWhenHigher={false} sameNote="no change"
        />
        <ChangeBox
          icon="home" label="On needs"
          before={before.features[keys.essential]} after={after.features[keys.essential]}
          betterWhenHigher={false} sameNote="no change, as needs aren't cut"
        />
      </div>

      <p className="section-description how-it-works-note">
        This is a preview only. Nothing is saved.
      </p>

    </section>

  );

}

export default PlanComparison;
