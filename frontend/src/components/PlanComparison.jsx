import { useState } from "react";

import { apiRequest } from "../api";
import { BEHAVIOUR_META, formatCurrency, formatMonthLabel } from "../pages/aiAnalysisShared";
import PlanMonthPicker from "./PlanMonthPicker";
import { planMonthOptions } from "../pages/aiAnalysisShared";
import BehaviourIcon from "./BehaviourIcon";


// "If You Follow the Suggested Plan" on the Quick Analysis pages: the
// model's result for the user's own amounts next to its result for the
// suggested plan, kept simple for first-time users - the answer first,
// one chart, then what changes. "Use This Plan" writes the plan to the
// user's budget and savings target, the same as "Apply to Budget" on
// the Recommendations page.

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

// Segments narrower than this don't have room for a label; the legend
// and the hover tooltip still name them.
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
      <span className="plan-change-value">{percent(before)} ➜ {percent(after)}</span>
      <span className={`plan-change-note ${same ? "" : better ? "plan-change-note-good" : "plan-change-note-bad"}`}>
        {same ? sameNote : `${diff > 0 ? "▲" : "▼"} ${percent(Math.abs(diff))}`}
      </span>
    </div>

  );

}


function PlanComparison({ before, after, featureSet = "C", userId = null }) {

  const [confirming, setConfirming] = useState(false);
  const [applying, setApplying] = useState(false);
  const [applyError, setApplyError] = useState("");
  const [appliedMessage, setAppliedMessage] = useState("");
  const [applyMonth, setApplyMonth] = useState(() => planMonthOptions().nextMonth);

  const keys = FEATURE_KEYS[featureSet];
  const changed = before.spending_behaviour !== after.spending_behaviour;

  const reducedCategories = before.spending_plan.categories.filter((item) => item.status === "Reduce");
  const savings = before.spending_plan.savings;

  const handleUsePlan = async () => {

    setApplying(true);
    setApplyError("");

    try {

      // The Miscellaneous row adds up the user's custom categories
      // in AI Analysis, so the budgets go on those real categories
      const budgetItems = reducedCategories.flatMap((item) =>
        item.breakdown && item.breakdown.some((part) => part.category !== "Miscellaneous")
          ? item.breakdown
          : [item]
      );

      await Promise.all(budgetItems.map((item) =>
        apiRequest("/budgets", {
          method: "POST",
          body: JSON.stringify({
            user_id: userId,
            month: applyMonth,
            category: item.category,
            budget_amount: item.suggested_amount
          })
        })
      ));

      await apiRequest("/savings-goal", {
        method: "PUT",
        body: JSON.stringify({
          user_id: userId,
          monthly_savings_target: savings.suggested_amount
        })
      });

      setAppliedMessage(
        `✅ Plan saved - your ${formatMonthLabel(applyMonth)} budgets and monthly savings target have been updated.`
      );
      setConfirming(false);

    }

    catch (err) {

      setApplyError(err.message);

    }

    finally {

      setApplying(false);

    }

  };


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
        <span className="plan-answer-arrow">➜</span>
        <span className={`status-badge ${BEHAVIOUR_META[after.spending_behaviour]?.className || ""}`}><BehaviourIcon behaviour={after.spending_behaviour} /> {after.spending_behaviour}</span>
        <span>
          {changed
            ? <>Your spending behaviour would become <strong>{after.spending_behaviour}</strong>.</>
            : <>Your spending behaviour would stay <strong>{after.spending_behaviour}</strong>, but the chart shows how much closer the plan moves you.</>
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
          betterWhenHigher={false} sameNote="no change - needs aren't cut"
        />
      </div>

      {userId && reducedCategories.length > 0 && (

        <div className="plan-use">

          {appliedMessage ? (
            <p className="plan-use-done">{appliedMessage}</p>
          ) : (
            <>
              <button type="button" className="predict-button" onClick={() => setConfirming(true)}>
                ✅ Use This Plan
              </button>
              <p className="section-description">
                Saves the suggested amounts as your budgets for the month you choose and updates your
                monthly savings target. You can change them any time on the Budgets page.
              </p>
            </>
          )}

        </div>

      )}

      <p className="section-description how-it-works-note">
        Predicting is a what-if only - nothing changes until you press Use This Plan.
      </p>

      {confirming && (

        <div className="modal-overlay" onClick={() => !applying && setConfirming(false)}>

          <div className="modal-card" onClick={(event) => event.stopPropagation()}>

            <h3>Use this plan?</h3>

            <PlanMonthPicker value={applyMonth} onChange={setApplyMonth} disabled={applying} />

            <p className="section-description">
              These will be saved to your {formatMonthLabel(applyMonth)} budget:
            </p>

            <ul className="plan-preview-list">

              {reducedCategories.map((item) => (
                <li className="plan-preview-row" key={item.category}>
                  <span>{item.category.replace(/_/g, " ")} budget</span>
                  <span>{formatCurrency(item.amount)} → <strong>{formatCurrency(item.suggested_amount)}</strong></span>
                </li>
              ))}

              <li className="plan-preview-row plan-preview-row-savings">
                <span><span className="material-symbols-outlined inline-icon" aria-hidden="true">savings</span> Monthly savings target</span>
                <span>{formatCurrency(savings.current_amount)} → <strong>{formatCurrency(savings.suggested_amount)}</strong></span>
              </li>

            </ul>

            <p className="plan-preview-note">
              Your past expenses will not be changed.
            </p>

            {applyError && <p className="form-error">{applyError}</p>}

            <div className="modal-actions">

              <button
                type="button"
                className="predict-button secondary-button"
                onClick={() => setConfirming(false)}
                disabled={applying}
              >
                Cancel
              </button>

              <button type="button" className="predict-button" onClick={handleUsePlan} disabled={applying}>
                {applying ? "Saving..." : "Yes, use this plan"}
              </button>

            </div>

          </div>

        </div>

      )}

    </section>

  );

}

export default PlanComparison;
