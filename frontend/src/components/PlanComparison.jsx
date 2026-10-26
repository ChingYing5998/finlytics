import { BEHAVIOUR_META } from "../pages/aiAnalysisShared";


// Before vs After table for "Predict with Suggested Plan" on the Quick
// Analysis pages: the model's result for the user's own amounts next to
// its result for the suggested plan.

const FEATURE_ROWS = {
  C: [
    { key: "Savings_Rate", label: "Desired Savings Rate" },
    { key: "Expense_Ratio", label: "Expense Ratio" },
    { key: "Essential_Spending_Ratio", label: "Essential Spending Ratio" }
  ],
  E: [
    { key: "Savings_Rate", label: "Desired Savings Rate" },
    { key: "Expense_Ratio_All", label: "Expense Ratio (all expenses)" },
    { key: "Essential_Spending_Ratio_All", label: "Essential Spending Ratio (needs + commitments)" }
  ]
};

const percent = (value) => `${(value * 100).toFixed(1)}%`;


function BehaviourBadge({ behaviour }) {

  return (
    <span className={`status-badge ${BEHAVIOUR_META[behaviour]?.className || ""}`}>
      {BEHAVIOUR_META[behaviour]?.icon} {behaviour}
    </span>
  );

}


function PlanComparison({ before, after, featureSet = "C" }) {

  const changed = before.spending_behaviour !== after.spending_behaviour;

  return (

    <section className="card">

      <h2>
        <span className="section-icon-badge section-icon-badge-accent">
          <span className="material-symbols-outlined" aria-hidden="true">compare_arrows</span>
        </span>
        Before vs After: Suggested Plan
      </h2>

      <p className="section-description">
        {changed ? (
          <>
            Following the suggested plan would change your spending behaviour from{" "}
            <strong>{before.spending_behaviour}</strong> to <strong>{after.spending_behaviour}</strong>.
          </>
        ) : (
          <>
            Your spending behaviour would stay <strong>{after.spending_behaviour}</strong>, but the
            probabilities and ratios below show how much closer the plan moves you.
          </>
        )}
      </p>

      <div className="table-scroll-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th></th>
              <th>Your amounts</th>
              <th>Suggested plan</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td><strong>Spending behaviour</strong></td>
              <td><BehaviourBadge behaviour={before.spending_behaviour} /></td>
              <td><BehaviourBadge behaviour={after.spending_behaviour} /></td>
            </tr>
            {Object.keys(before.probabilities).map((group) => (
              <tr key={group}>
                <td>{group} probability</td>
                <td>{percent(before.probabilities[group])}</td>
                <td>{percent(after.probabilities[group] ?? 0)}</td>
              </tr>
            ))}
            {FEATURE_ROWS[featureSet].map((row) => (
              <tr key={row.key}>
                <td>{row.label}</td>
                <td>{percent(before.features[row.key])}</td>
                <td>{percent(after.features[row.key])}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <p className="section-description how-it-works-note">
        This is a what-if prediction only - nothing is saved and your budget is not changed.
      </p>

    </section>

  );

}

export default PlanComparison;
