import { useState } from "react";

import { apiRequest } from "../api";
import {
  CATEGORY_META,
  formatCurrency,
  formatPercent1,
  formatMonthLabel
} from "../pages/aiAnalysisShared";
import AnalysisPeriodHeader from "./AnalysisPeriodHeader";
import PlanMonthPicker from "./PlanMonthPicker";
import CategoryIcon from "./CategoryIcon";
import { planMonthOptions } from "../pages/aiAnalysisShared";

/*
 * CATEGORY_META covers the model's categories plus Miscellaneous.
 * A custom category a user created (e.g. Travel) still appears in
 * result.spending_plan.categories, so fall back to the category's
 * own name for any category CATEGORY_META doesn't recognise.
 */
const categoryDisplay = (categoryName) =>
  CATEGORY_META[categoryName] || {
    icon: "📦",
    label: categoryName.replace(/_/g, " ")
  };

// Practical tips shown in each flagged category's recommendation, so
// the advice says what to actually do rather than only "review it".
// Worded so they suit everyone using the app - students and teenagers
// on an allowance as well as working adults.
const CATEGORY_TIPS = {
  Entertainment: "Set a monthly limit for fun spending, cancel subscriptions you rarely use, and choose free activities sometimes.",
  Eating_Out: "Eat at home more often and bring food from home instead of buying meals outside.",
  Groceries: "Make a shopping list, compare prices and avoid buying things you don't need.",
  Transport: "Walk, take public transport or share rides when you can, and plan trips to avoid extra travel.",
  Utilities: "Switch off lights and devices when not in use, and check if there's a cheaper phone or internet plan.",
  Rent: "Rent is usually fixed. When you can, compare cheaper options or share the cost.",
  Healthcare: "Check if insurance, a family plan or a government clinic can cover some of these costs.",
  Education: "Look for scholarships, discounts or lower-cost options.",
  Insurance: "Compare plans and check that you're not paying twice for the same cover.",
  Loan_Repayment: "Avoid borrowing more, and pay off the most expensive debt first.",
  Miscellaneous: "Write down small purchases for a month to see where the money goes."
};

// The discretionary ("wants") categories - the main source of
// unnecessary spending.
const WANT_CATEGORIES = ["Entertainment", "Eating_Out", "Miscellaneous"];

/*
 * Which SHAP feature a flagged category's recommendation addresses -
 * essential categories (Rent, Groceries, Transport, Utilities) roll
 * up into Essential Spending Ratio, discretionary ones (Entertainment,
 * Eating Out) into the overall Expense Ratio. A category with no
 * dataset reference range (a custom category) isn't tied to either -
 * it's flagged on its own share-of-income rule instead.
 */
// The Miscellaneous row adds up the user's custom categories (e.g.
// Travel, Gifts) in AI Analysis, so budgets are set on those real
// categories. Quick Analysis has no breakdown, so the row is used as is.
const budgetItems = (items) => items.flatMap((item) =>
  item.breakdown && item.breakdown.some((part) => part.category !== "Miscellaneous")
    ? item.breakdown
    : [item]
);

// "Travel (RM600), Gifts (RM300)" for the Miscellaneous row
const describeBreakdown = (item) =>
  (item.breakdown || [])
    .filter((part) => part.category !== "Miscellaneous")
    .map((part) => `${part.category.replace(/_/g, " ")} (${formatCurrency(part.amount)})`)
    .join(", ");

const categoryShapDriver = (item) => {
  if (!item.has_reference_range) return null;
  return item.is_essential ? "Essential_Spending_Ratio" : "Expense_Ratio";
};

// Names which goal(s) paid for a category's savings-funded spending -
// "China Trip savings" for the common single-goal case, or a plain
// count when more than one goal contributed.
const describeSavingsFundedGoals = (goals) => {

  if (!goals || goals.length === 0) return "savings";

  if (goals.length === 1) return `${goals[0].name} savings`;

  return `${goals.length} savings goals`;

};

// Badge shown on each compact category tile in "Your Spending
// Categories" - a quick-glance version of the same status every
// other section already derives from item.status/level.
const categoryTileBadge = (item) => {

  if (item.status === "Reduce") return { label: "Above Your Usual Range", className: "category-tile-badge-danger" };
  if (item.status === "Review") return { label: "Worth Reviewing", className: "category-tile-badge-warning" };
  if (item.status === "No Reference Range") return { label: "No Usual Range to Compare", className: "category-tile-badge-neutral" };
  if (item.level === "Low") return { label: "Below Your Usual Range", className: "category-tile-badge-neutral" };

  return { label: "Within Your Usual Range", className: "category-tile-badge-success" };

};

// Shared by Recommendations (a live result, with "Try Suggested Plan"
// and Before/After) and FinancialHistoryDetail (a past one - read
// only, so those two interactive pieces are hidden via
// interactive={false}). Both hand this the same shaped `result`, so
// the two pages never drift apart in what they show.

function RecommendationsBody({
  result,
  month,
  loading = false,
  interactive = true,
  showHeader = true,
  userId = null,
  onPredictPlan = null,
  predictingPlan = false
}) {

  // null | "preview" | "simulate" | "confirm" - which step of the
  // suggested-plan modal is showing, if any. Neither "simulate" nor
  // "confirm"/apply re-runs the spending behaviour model: every
  // number they show (suggested amounts, projected rate/ratio) was
  // already computed by build_spending_plan() when the page's one
  // real analysis ran, so there's nothing to wait on and nothing
  // that needs the "running the model…" progress bar.
  const [planModalStep, setPlanModalStep] = useState(null);
  const [applyingBudget, setApplyingBudget] = useState(false);
  const [applyBudgetMessage, setApplyBudgetMessage] = useState("");
  const [applyBudgetError, setApplyBudgetError] = useState("");
  const [appliedThisSession, setAppliedThisSession] = useState(false);
  const [applyMonth, setApplyMonth] = useState(() => planMonthOptions().nextMonth);
  const [showAllCategories, setShowAllCategories] = useState(false);
  const [openOverflowKey, setOpenOverflowKey] = useState(null);

  /*
   * Categories above their observed reference range.
   *
   * Essential/fixed categories such as Rent are flagged for
   * review but should not be automatically reduced.
   *
   * Discretionary categories may receive a suggested
   * planning amount.
   */
  const flaggedCategories = result.spending_plan.categories.filter(
    (item) => item.status === "Reduce" || item.status === "Review"
  );

  const reducibleCategories = result.spending_plan.categories.filter(
    (item) => item.status === "Reduce"
  );

  // Which categories had spending paid from a savings goal this
  // month (e.g. Travel funded from China Trip) - a category can show
  // RM0/low income-funded spending here while real money was still
  // spent on it, so this is what explains the difference rather than
  // leaving it looking like nothing happened.
  const savingsFundedByCategory = Object.fromEntries(
    (result.savings_funded_categories || []).map(
      (item) => [item.category, item]
    )
  );

  // The Miscellaneous row is made of custom categories, so look
  // those up too
  const savingsFundedFor = (item) =>
    savingsFundedByCategory[item.category]
    || (item.breakdown || []).map((part) => savingsFundedByCategory[part.category]).find(Boolean);

  // One compact recommendation card per flagged category (actionable -
  // tinted), plus one generic reassurance card for each of the 3 SHAP
  // features that has no flagged category under it (e.g. Savings_Rate
  // never maps to a category, so it always gets a generic card unless
  // every feature already has an actionable one). This ties every
  // card back to the SHAP feature it addresses, so the XAI connection
  // stays visible even when there's nothing to flag.
  const income = result.features.Income;

  const buildCategoryCard = (item) => {

    const meta = categoryDisplay(item.category);
    const goal = item.linked_goal;
    const savingsFunded = savingsFundedFor(item);
    const shapDriver = categoryShapDriver(item);
    const breakdownText = describeBreakdown(item);

    return {
      key: item.category,
      flagged: true,
      icon: <CategoryIcon category={item.category} size={32} />,
      title: meta.label.endsWith("Spending") ? `Review ${meta.label}` : `Review ${meta.label} Spending`,
      badgeLabel: item.has_reference_range ? "Above Your Usual Range" : "Worth Reviewing",
      isTopShapDriver: shapDriver && shapDriver === result.top_shap_feature,
      // How far over its usual range this category is, in percentage
      // points of income - used to rank which flagged categories are
      // the most worth surfacing as a full card when several are
      // flagged at once. Custom categories have no q75 to measure
      // against, so their raw share of income stands in instead.
      excess: item.has_reference_range
        ? item.percent_of_income - item.reference_range.q75
        : item.percent_of_income,
      description: item.has_reference_range ? (
        <>
          You spent {formatCurrency(item.amount)}{" "}
          ({formatPercent1(item.percent_of_income)} of your income)
          on {meta.label} this month. People with the same monthly
          money (income or allowance) as you usually spend{" "}
          {formatCurrency(item.reference_range.q25 * income)} – {formatCurrency(item.reference_range.q75 * income)}{" "}
          ({formatPercent1(item.reference_range.q25)} – {formatPercent1(item.reference_range.q75)}), so you
          spend about{" "}
          <strong>{formatCurrency(Math.max(item.amount - item.reference_range.q75 * income, 0))} more</strong>{" "}
          than usual.
          {breakdownText && <> This is made up of {breakdownText}.</>}
        </>
      ) : (
        <>
          You spend {formatCurrency(item.amount)}/month on{" "}
          {meta.label} ({formatPercent1(item.percent_of_income)}{" "}
          of your income), which is a large enough share to flag, although
          there's no usual range to compare this category against.
        </>
      ),
      savingsFundedNote: savingsFunded ? (
        <>
          🪙 On top of this, {formatCurrency(savingsFunded.amount)}{" "}
          was spent on {meta.label} this month paid from{" "}
          {describeSavingsFundedGoals(savingsFunded.goals)}.
        </>
      ) : null,
      recommendationText: !item.has_reference_range ? (
        goal ? (
          <>
            {meta.label} spending is associated with your{" "}
            {goal.name} goal. Review your remaining
            goal balance ({formatCurrency(goal.remaining_amount)}{" "}
            left to save) before changing this spending.
          </>
        ) : (
          <>
            Review whether this is a one-time or recurring expense, as
            there's no usual range to suggest a target amount from.
          </>
        )
      ) : item.is_essential ? (
        <>
          {CATEGORY_TIPS[item.category] || "Look for cheaper options for this cost where practical."}{" "}
          {item.category !== "Rent" && (
            <>This is a need, so the app won&apos;t tell you to cut it, but bringing it down to the usual{" "}
            {formatCurrency(item.reference_range.q75 * income)} would free up{" "}
            {formatCurrency(Math.max(item.amount - item.reference_range.q75 * income, 0))} a month.</>
          )}
        </>
      ) : (
        <>
          {CATEGORY_TIPS[item.category] || `Consider setting a lower monthly budget for ${meta.label.toLowerCase()}.`}{" "}
          The suggested amount below is a first step (25% less), not a requirement.
          {goal && (
            <> Part of this is linked to your {goal.name} goal ({formatCurrency(goal.remaining_amount)}{" "}
            left to save), so check that goal before cutting it.</>
          )}
        </>
      ),
      footer: item.status === "Reduce" ? {
        suggested: item.suggested_amount,
        redirected: item.redirected_amount
      } : null
    };

  };

  const FEATURE_CARD_META = {
    Savings_Rate: {
      icon: "savings",
      title: "Maintain Your Savings Target",
      lowerLabel: "desired savings rate",
      recommendationText: "Continue maintaining your current savings target. You may consider setting a specific goal to stay consistent.",
      Low: {
        title: "Increase Your Savings Target",
        recommendationText: "Try to raise your monthly savings target towards the typical range. Even a small increase builds a stronger financial buffer."
      }
    },
    Expense_Ratio: {
      icon: "receipt_long",
      title: "Monitor Your Expense Ratio",
      lowerLabel: "expense ratio",
      recommendationText: "Continue monitoring your discretionary spending to stay within a healthy range.",
      High: {
        title: "Reduce Your Expense Ratio",
        recommendationText: "Your total spending is high for your income. Review your spending across categories to find where you can cut back."
      }
    },
    Essential_Spending_Ratio: {
      icon: "home",
      title: "Keep Monitoring Essential Expenses",
      lowerLabel: "essential spending ratio",
      recommendationText: "Continue monitoring your essential expenses (e.g., rent, groceries, transport) and keep enough income available for your savings goals.",
      High: {
        title: "Review Your Essential Expenses",
        recommendationText: "A large share of your income goes to essential costs. Review recurring commitments such as housing and utilities where practical."
      }
    }
  };

  // Low / Typical / High against the dataset range, sent by the
  // backend. Older saved results don't have it, so those keep the
  // previous "within your usual range" wording.
  // Which level is a problem for each feature - low savings, or high
  // total / essential spending. The other direction (e.g. low
  // essential spending) is shown but doesn't need attention.
  const CONCERN_LEVEL = {
    Savings_Rate: "Low",
    Expense_Ratio: "High",
    Essential_Spending_Ratio: "High"
  };

  const LEVEL_WORDING = {
    Low: { badge: "Below Your Usual Range", phrase: "below the typical range" },
    High: { badge: "Above Your Usual Range", phrase: "above the typical range" },
    Typical: { badge: "Within Your Usual Range", phrase: "within your usual range" }
  };

  const buildFeatureCard = (feature) => {

    const level = result.feature_levels?.[feature] || "Typical";
    const concern = level === CONCERN_LEVEL[feature];
    const meta = { ...FEATURE_CARD_META[feature], ...(concern ? FEATURE_CARD_META[feature][level] : {}) };
    const wording = LEVEL_WORDING[level] || LEVEL_WORDING.Typical;
    const isTop = feature === result.top_shap_feature;
    const value = result.features[feature];

    return {
      key: `feature-${feature}`,
      flagged: concern,
      icon: meta.icon,
      title: meta.title,
      badgeLabel: wording.badge,
      isTopShapDriver: isTop && concern,
      excess: 0,
      description: (
        <>
          Your {meta.lowerLabel} is {formatPercent1(value)}, which is {wording.phrase}
          {isTop ? (
            <> and was the strongest factor in your {result.spending_behaviour} classification.</>
          ) : (
            <>.</>
          )}
        </>
      ),
      savingsFundedNote: null,
      recommendationText: meta.recommendationText,
      footer: null
    };

  };

  const allRecommendationCards = [
    ...flaggedCategories.map(buildCategoryCard),
    ...["Savings_Rate", "Expense_Ratio", "Essential_Spending_Ratio"]
      .filter((feature) => !flaggedCategories.some((item) => categoryShapDriver(item) === feature))
      .map(buildFeatureCard)
  ];

  // Showing every flagged category as a full card gets overwhelming
  // once more than a few are above range - rank by priority instead
  // and only give the top ones the full card treatment. Priority
  // order: whichever card addresses the SHAP model's single most
  // influential feature always leads (ties the XAI explanation to
  // the recommendation list), then flagged categories ranked by how
  // far over their usual range they are, then the generic
  // reassurance cards for features nothing else already covers.
  const CARD_LIMIT = 3;

  const cardTier = (card) => {
    if (card.isTopShapDriver) return 0;
    if (card.flagged) return 1;
    return 2;
  };

  const sortedRecommendationCards = [...allRecommendationCards].sort((a, b) => {
    const tierDiff = cardTier(a) - cardTier(b);
    return tierDiff !== 0 ? tierDiff : b.excess - a.excess;
  });

  const recommendationCards = sortedRecommendationCards.slice(0, CARD_LIMIT);

  // Several cards can address the top SHAP feature (e.g. two essential
  // categories); only the highest-priority one gets the label.
  const topPriorityKey = sortedRecommendationCards.find((card) => card.isTopShapDriver)?.key;

  // Flagged categories bumped out of the top cards still need to be
  // visible somewhere on this page, just not as full cards - listed
  // compactly below instead. (A reassurance feature card that didn't
  // make the cut is simply dropped - "Within Your Usual Range" isn't
  // something that needs surfacing twice.)
  const overflowFlaggedCards = sortedRecommendationCards
    .slice(CARD_LIMIT)
    .filter((card) => card.flagged);

  // ---- Unnecessary spending (wants) summary ----
  const wantItems = result.spending_plan.categories.filter(
    (item) => WANT_CATEGORIES.includes(item.category) && item.reference_range
  );
  const wantsTotal = wantItems.reduce((sum, item) => sum + item.amount, 0);
  const wantsTypicalMax = wantItems.reduce((sum, item) => sum + item.reference_range.q75 * income, 0);
  const wantsExcess = Math.max(wantsTotal - wantsTypicalMax, 0);

  // ---- Overview counts ----
  const needsAttentionCount = flaggedCategories.length;
  const withinRangeCount = result.spending_plan.categories.filter((item) => item.status === "Maintain").length;
  const specialNoteCount = result.spending_plan.categories.filter((item) => !item.has_reference_range).length;

  // ---- Plain-language figures for the priority cards ----
  // feature_ranges is the dataset Q25-Q75 behind each Low / Typical /
  // High level, so the cards can say what "usual" means. Results saved
  // before it existed simply leave the "most people" part out.
  const featureRanges = result.feature_ranges || {};
  const usualRange = (feature) => featureRanges[feature]
    ? `${formatPercent1(featureRanges[feature].q25)} – ${formatPercent1(featureRanges[feature].q75)}`
    : null;
  const savingsLevel = result.feature_levels?.Savings_Rate;
  const firstFlagged = flaggedCategories[0];

  const visibleCategories = showAllCategories
    ? result.spending_plan.categories
    : result.spending_plan.categories.slice(0, 6);


  // Only ever writes category budgets + the monthly savings target -
  // never touches a real transaction, and never re-runs the model
  // (the suggested numbers it writes were already computed by the
  // one real analysis this page is showing).
  const handleApplyToBudget = async () => {

    if (!userId || reducibleCategories.length === 0) return;

    setApplyingBudget(true);
    setApplyBudgetError("");

    try {

      await Promise.all(budgetItems(reducibleCategories).map((item) =>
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
          monthly_savings_target: result.spending_plan.savings.suggested_amount
        })
      });

      setAppliedThisSession(true);
      setApplyBudgetMessage(`✅ Applied to your ${formatMonthLabel(applyMonth)} budget.`);
      setPlanModalStep(null);

    }

    catch (err) {

      setApplyBudgetError(`Could not apply to budget: ${err.message}`);

    }

    finally {

      setApplyingBudget(false);

    }

  };


  return (

    <>

      {showHeader && (
        <AnalysisPeriodHeader result={result} month={month} />
      )}


      {/* =================================================
          Overview
          ================================================= */}

      <div className="result-section">

        <h3>
          <span className="section-icon-badge section-icon-badge-accent">
            <span className="material-symbols-outlined" aria-hidden="true">analytics</span>
          </span>
          Overview
        </h3>

        <div className="recommendations-overview-grid">

          {[
            {
              tone: "danger",
              icon: "priority_high",
              value: needsAttentionCount,
              label: "For review",
              hint: "Above your usual range and may need attention."
            },
            {
              tone: "success",
              icon: "check",
              value: withinRangeCount,
              label: "Within range",
              hint: "In line with people who have the same monthly money."
            },
            {
              tone: "neutral",
              icon: "info",
              value: specialNoteCount,
              label: "No usual range",
              hint: "Not enough data to compare against, or paid from savings."
            }
          ].map((tile) => (

            <div className={`overview-tile overview-tile-${tile.tone}`} key={tile.tone} title={tile.hint}>
              <span className="overview-tile-icon" aria-hidden="true">
                <span className="material-symbols-outlined">{tile.icon}</span>
              </span>
              <span className="overview-tile-text">
                <span className="overview-tile-value">{tile.value}</span>
                <span className="overview-tile-label">{tile.label}</span>
              </span>
            </div>

          ))}

        </div>

      </div>


      {/* =================================================
          Unnecessary Spending
          ================================================= */}

      {wantItems.length > 0 && (

        <div className="result-section">

          <h3>
            <span className="section-icon-badge section-icon-badge-accent">
              <span className="material-symbols-outlined" aria-hidden="true">shopping_bag</span>
            </span>
            Your Unnecessary Spending
          </h3>

          <p className="section-description">
            Spending on things you <strong>want</strong> (not need) that is more than usual.
          </p>

          {wantsExcess > 0 ? (

            <>

              <div className="unnecessary-summary">

                <span className="unnecessary-summary-icon">
                  <span className="material-symbols-outlined" aria-hidden="true">savings</span>
                </span>

                <div className="unnecessary-summary-text">
                  <p className="unnecessary-summary-label">You could save up to</p>
                  <p className="unnecessary-summary-amount">{formatCurrency(wantsExcess)} <span>a month</span></p>
                  <p className="unnecessary-summary-sub">
                    if you spent on eating out, entertainment and other spending like most people with
                    the same monthly money (income or allowance) as you.
                  </p>
                </div>

              </div>

              <div className="unnecessary-card-grid">

                {wantItems.map((item) => {

                  const meta = categoryDisplay(item.category);
                  const usualMax = item.reference_range.q75 * income;
                  const above = Math.max(item.amount - usualMax, 0);

                  // Bar: the whole bar is the larger of spent and usual; the
                  // usual part is blue-grey and anything above it is orange
                  const scale = Math.max(item.amount, usualMax, 1);
                  const usualWidth = (Math.min(item.amount, usualMax) / scale) * 100;
                  const overWidth = (above / scale) * 100;
                  const markerLeft = (usualMax / scale) * 100;

                  return (

                    <div className="unnecessary-card" key={item.category}>

                      <div className="unnecessary-card-header">
                        <h4 className="category-label-with-icon"><CategoryIcon category={item.category} size={28} />{meta.label}</h4>
                        {above > 0 ? (
                          <span className="unnecessary-pill unnecessary-pill-over">+{formatCurrency(above)} over</span>
                        ) : (
                          <span className="unnecessary-pill unnecessary-pill-ok">Normal</span>
                        )}
                      </div>

                      <div className="unnecessary-bar" aria-hidden="true">
                        <span className="unnecessary-bar-usual" style={{ width: `${usualWidth}%` }} />
                        {overWidth > 0 && (
                          <span className="unnecessary-bar-over" style={{ width: `${overWidth}%` }} />
                        )}
                        <span className="unnecessary-bar-marker" style={{ left: `${markerLeft}%` }} />
                      </div>

                      <div className="unnecessary-bar-labels">
                        <span>You spent <strong>{formatCurrency(item.amount)}</strong></span>
                        <span>Usual: up to <strong>{formatCurrency(usualMax)}</strong></span>
                      </div>

                      {item.status === "Reduce" && (
                        <div className="unnecessary-card-tip">
                          <span className="material-symbols-outlined" aria-hidden="true">lightbulb</span>
                          <div>
                            {/* The plan cuts by 25% at a time, so a big gap is a
                                first step rather than the whole way to usual */}
                            <p className="unnecessary-card-tip-title">
                              {item.suggested_amount > usualMax ? "First step next month" : "Next month"}
                            </p>
                            <p>
                              Try spending <strong>{formatCurrency(item.suggested_amount)}</strong> (25% less) to
                              save <strong>{formatCurrency(item.redirected_amount)}</strong>
                              {item.suggested_amount > usualMax
                                ? <>, then keep going until you reach about <strong>{formatCurrency(usualMax)}</strong>.</>
                                : <> and be back in the usual range.</>}
                            </p>
                            <p className="unnecessary-card-tip-advice">{CATEGORY_TIPS[item.category]}</p>
                          </div>
                        </div>
                      )}

                    </div>

                  );

                })}

              </div>

            </>

          ) : (

            <div className="unnecessary-hero unnecessary-hero-ok">
              <p className="unnecessary-hero-title">
                <span className="material-symbols-outlined" aria-hidden="true">check_circle</span>
                Your spending on wants is normal
              </p>
              <p>
                You spend {formatCurrency(wantsTotal)} a month on eating out, entertainment and other spending, which is
                normal for people with the same monthly money as you.
              </p>
            </div>

          )}

        </div>

      )}


      {/* =================================================
          Your Top Recommendations
          ================================================= */}

      <div className="result-section">

        <h3>
          <span className="section-icon-badge section-icon-badge-accent">
            <span className="material-symbols-outlined" aria-hidden="true">star</span>
          </span>
          Your Top Recommendations
        </h3>

        <p className="section-description">
          Up to 3 suggestions, in order of importance: first the one tied to
          the biggest factor in your {result.spending_behaviour} result, then
          the categories furthest above their usual range.
        </p>

        <div className="rec-card-grid">

          {recommendationCards.map((card) => (

            <div className={`rec-card ${card.flagged ? "rec-card-flagged" : ""}`} key={card.key}>

              <div className="rec-card-header">
                <span className="rec-card-icon">
                  {typeof card.icon === "string" ? (
                    <span className="category-icon" style={{ "--category-colour": "var(--accent)", width: 32, height: 32 }} aria-hidden="true">
                      <span className="material-symbols-outlined" style={{ fontSize: 19 }}>{card.icon}</span>
                    </span>
                  ) : card.icon}
                </span>
                <span className="rec-card-title">{card.title}</span>
              </div>

              <span className={`status-badge ${card.flagged ? "status-badge-danger" : "status-badge-success"}`}>
                {card.badgeLabel}
              </span>

              <p className="flag-card-label"><span className="material-symbols-outlined label-icon" aria-hidden="true">search</span>Why this recommendation?</p>

              <p className="rec-card-description">{card.description}</p>

              {card.savingsFundedNote && (
                <p className="section-description">{card.savingsFundedNote}</p>
              )}

              {card.key === topPriorityKey && (
                <p className="flag-card-shap-relevance">
                  <span className="material-symbols-outlined label-icon" aria-hidden="true">star</span>Top priority: most influential to this classification (SHAP)
                </p>
              )}

              <div className="rec-card-recommendation-box">
                <p className="flag-card-label"><span className="material-symbols-outlined label-icon" aria-hidden="true">lightbulb</span>Recommendation</p>
                <p className="rec-card-description">{card.recommendationText}</p>
              </div>

              {card.footer && (

                <div className="rec-card-footer">

                  <div>
                    <p className="rec-card-footer-label">Suggested amount</p>
                    <p className="rec-card-footer-value">{formatCurrency(card.footer.suggested)}/month</p>
                  </div>

                  {card.footer.redirected > 0 && (
                    <div>
                      <p className="rec-card-footer-label">Potential amount redirected</p>
                      <p className="rec-card-footer-value rec-card-footer-value-success">
                        {formatCurrency(card.footer.redirected)}/month
                      </p>
                    </div>
                  )}

                </div>

              )}

            </div>

          ))}

        </div>

        {overflowFlaggedCards.length > 0 && (

          <div className="rec-overflow">

            <p className="section-description rec-overflow-intro">
              + {overflowFlaggedCards.length} more{" "}
              {overflowFlaggedCards.length === 1 ? "category needs" : "categories need"} attention:
            </p>

            <ul className="rec-overflow-list">

              {overflowFlaggedCards.map((card) => {

                const meta = card.key.startsWith("feature-")
                  ? { icon: card.icon, label: card.title }
                  : categoryDisplay(card.key);

                const isOpen = openOverflowKey === card.key;

                return (

                  <li className="rec-overflow-item" key={card.key}>

                    <button
                      type="button"
                      className="rec-overflow-row rec-overflow-toggle"
                      onClick={() => setOpenOverflowKey(isOpen ? null : card.key)}
                      aria-expanded={isOpen}
                    >
                      <span className="rec-overflow-label">
                        {isOpen ? "▾" : "▸"} {meta.label}
                      </span>
                      <span className="status-badge status-badge-danger">{card.badgeLabel}</span>
                    </button>

                    {isOpen && (

                      <div className="rec-overflow-details">

                        <p className="flag-card-label"><span className="material-symbols-outlined label-icon" aria-hidden="true">search</span>Why this recommendation?</p>
                        <p className="rec-card-description">{card.description}</p>

                        <p className="flag-card-label"><span className="material-symbols-outlined label-icon" aria-hidden="true">lightbulb</span>Recommendation</p>
                        <p className="rec-card-description">{card.recommendationText}</p>

                        {card.footer && (
                          <p className="section-description">
                            Suggested amount: <strong>{formatCurrency(card.footer.suggested)}/month</strong>
                            {card.footer.redirected > 0 && (
                              <> · Potential amount redirected: <strong>{formatCurrency(card.footer.redirected)}/month</strong></>
                            )}
                          </p>
                        )}

                      </div>

                    )}

                  </li>

                );

              })}

            </ul>

          </div>

        )}

      </div>


      {/* =================================================
          Your Spending Categories
          ================================================= */}

      <div className="result-section">

        <div className="card-header-row">
          <h3>
            <span className="section-icon-badge section-icon-badge-accent">
              <span className="material-symbols-outlined" aria-hidden="true">category</span>
            </span>
            Your Spending Categories
          </h3>
          {result.spending_plan.categories.length > 6 && (
            <button
              type="button"
              className="card-header-link"
              onClick={() => setShowAllCategories((current) => !current)}
            >
              {showAllCategories ? "Show Fewer" : "View All Categories"}
            </button>
          )}
        </div>

        <p className="section-description">
          How much you spent in each category this month, compared with what
          people with the same monthly money usually spend.
        </p>

        <div className="category-tile-grid">

          {visibleCategories.map((item) => {

            const meta = categoryDisplay(item.category);
            const savingsFunded = savingsFundedFor(item);
            const badge = categoryTileBadge(item);

            return (

              <div className="category-tile" key={item.category}>

                <div className="category-tile-head">
                  <span className="category-tile-name category-label-with-icon"><CategoryIcon category={item.category} size={26} />{meta.label}</span>
                  {savingsFunded && (
                    <span title="Also has savings-funded spending this month" className="material-symbols-outlined inline-icon savings-funded-mark">savings</span>
                  )}
                </div>

                <p className="category-tile-amount">{formatCurrency(item.amount)}</p>
                <p className="category-tile-percent">{formatPercent1(item.percent_of_income)} of income</p>

                <span className={`category-tile-badge ${badge.className}`}>{badge.label}</span>

              </div>

            );

          })}

        </div>

        {Object.keys(savingsFundedByCategory).length > 0 && (
          <p className="section-description">
            🪙 marks a category with additional savings-funded spending
            this month, paid from money already saved in a goal, so it's
            excluded from the income-based figures above.
          </p>
        )}

      </div>


      {/* =================================================
          Suggested Financial Plan
          ================================================= */}

      <div className="result-section">

        <h3>
          <span className="section-icon-badge section-icon-badge-accent">
            <span className="material-symbols-outlined" aria-hidden="true">event_note</span>
          </span>
          {appliedThisSession
            ? "Next Suggested Financial Plan"
            : "Suggested Financial Plan"
          }
        </h3>

        {applyBudgetMessage && (
          <>
            <p className="section-description plan-apply-message">{applyBudgetMessage}</p>
            <p className="section-description">
              Your transactions and spending history were not changed.
              Only your budget amounts were updated.
            </p>
          </>
        )}

        {applyBudgetError && (
          <p className="form-error">{applyBudgetError}</p>
        )}

        {reducibleCategories.length > 0 ? (

          <>

            <p className="section-description">

              {appliedThisSession ? (

                <>
                  Categories below are still above your usual range
                  after your applied plan. This is another possible
                  scenario, not a required target.
                </>

              ) : (

                <>
                  Puts all the suggestions together in one monthly plan and shows
                  their combined effect on your savings and expense ratio. Only
                  wants above their usual range are reduced; needs are kept unchanged.
                </>

              )}

            </p>

            <table className="data-table">

              <thead>
                <tr>
                  <th>Category</th>
                  <th>Current</th>
                  <th>Suggested</th>
                </tr>
              </thead>

              <tbody>

                <tr>

                  <td>
                    <span className="category-label-with-icon"><span className="category-icon" style={{ "--category-colour": "var(--purple)", width: 26, height: 26 }} aria-hidden="true"><span className="material-symbols-outlined" style={{ fontSize: 16 }}>savings</span></span>Savings</span>
                  </td>

                  <td>
                    {formatCurrency(
                      result.spending_plan.savings.current_amount
                    )}
                  </td>

                  <td>
                    {formatCurrency(
                      result.spending_plan.savings.suggested_amount
                    )}
                  </td>

                </tr>

                {result.spending_plan.categories.map((item) => {

                  const meta = categoryDisplay(item.category);

                  return (

                    <tr key={item.category}>

                      <td>
                        <span className="category-label-with-icon">
                          <CategoryIcon category={item.category} size={26} />
                          {meta.label}
                        </span>
                      </td>

                      <td>
                        {formatCurrency(item.amount)}
                      </td>

                      <td>

                        {item.status === "Review"
                          ? "Review"
                          : formatCurrency(item.suggested_amount)
                        }

                      </td>

                    </tr>

                  );

                })}

              </tbody>

            </table>

            <div className="plan-summary plan-summary-highlight">

              <p className="plan-summary-title">If you follow this plan:</p>

              <p>
                Potential amount redirected from discretionary
                spending:{" "}
                <strong>
                  {formatCurrency(
                    result.spending_plan.savings.total_redirected
                  )}
                  /month
                </strong>
              </p>

              <p>
                Savings:{" "}
                <strong>
                  {formatCurrency(
                    result.spending_plan.savings.current_amount
                  )}
                  {" → "}
                  {formatCurrency(
                    result.spending_plan.savings.suggested_amount
                  )}
                  /month
                </strong>
              </p>

              <p>
                Savings rate:{" "}
                <strong>
                  {formatPercent1(
                    result.spending_plan.savings.current_rate
                  )}
                  {" → "}
                  {formatPercent1(
                    result.spending_plan.savings.suggested_rate
                  )}
                </strong>
              </p>

              <p>
                Expense ratio:{" "}
                <strong>
                  {formatPercent1(
                    result.features.Expense_Ratio
                  )}
                  {" → "}
                  {formatPercent1(
                    result.spending_plan.projected.expense_ratio
                  )}
                </strong>
              </p>

            </div>

            {onPredictPlan && (

              <>

                <button
                  type="button"
                  className="predict-button try-plan-button"
                  onClick={onPredictPlan}
                  disabled={predictingPlan}
                >
                  {predictingPlan ? "Predicting..." : "Predict with Suggested Plan"}
                </button>

                <p className="section-description">
                  Runs the model again with the suggested amounts to see how your spending
                  behaviour would change. Nothing is saved.
                </p>

              </>

            )}

            {/* Quick Analysis has its own Predict / Use This Plan
                flow (onPredictPlan), so it doesn't get this button too */}
            {(interactive || (userId && !onPredictPlan)) && reducibleCategories.length > 0 && (

              <>

                <button
                  type="button"
                  className="predict-button try-plan-button"
                  onClick={() => setPlanModalStep("preview")}
                  disabled={loading}
                >

                  {appliedThisSession
                    ? "Try Next Suggested Plan"
                    : "Try Suggested Plan"
                  }

                </button>

                <p className="section-description">
                  See how the suggested changes could affect your
                  budget before making any changes. Simulating is a
                  preview only, applying actually updates your budget.
                </p>

              </>

            )}

          </>

        ) : (

          <>

            <p className="section-description">
              None of your discretionary spending is above its usual
              range, so there&apos;s nothing to cut back right now.
              Here&apos;s what to focus on instead:
            </p>

            <ol className="financial-plan-priorities">

              <li className={`financial-plan-priority ${flaggedCategories.length > 0 ? "financial-plan-priority-warning" : "financial-plan-priority-success"}`}>

                <span className={`section-icon-badge ${flaggedCategories.length > 0 ? "section-icon-badge-warning" : "section-icon-badge-success"}`}>
                  <span className="material-symbols-outlined" aria-hidden="true">
                    {flaggedCategories.length > 0 ? "warning" : "check_circle"}
                  </span>
                </span>

                <div className="financial-plan-priority-body">

                  <span className="financial-plan-priority-label">Priority 1 · Spending</span>

                  {flaggedCategories.length > 0 ? (

                    <>
                      <p className="financial-plan-priority-text">
                        Review{" "}
                        {flaggedCategories.map((item) => categoryDisplay(item.category).label).join(", ")}{" "}
                        spending{flaggedCategories.every((item) => item.is_essential) ? " when practical" : ""}.
                      </p>

                      {firstFlagged.has_reference_range && (
                        <p className="financial-plan-priority-note">
                          {categoryDisplay(firstFlagged.category).label} is{" "}
                          {formatCurrency(firstFlagged.amount)} a month
                          ({formatPercent1(firstFlagged.percent_of_income)} of your income). People with
                          the same monthly money usually spend{" "}
                          {formatCurrency(firstFlagged.reference_range.q25 * income)} – {formatCurrency(firstFlagged.reference_range.q75 * income)}{" "}
                          ({formatPercent1(firstFlagged.reference_range.q25)} – {formatPercent1(firstFlagged.reference_range.q75)}),
                          so you spend about{" "}
                          <strong>{formatCurrency(Math.max(firstFlagged.amount - firstFlagged.reference_range.q75 * income, 0))} more</strong>.
                          {firstFlagged.is_essential && " It's a need, so the plan doesn't cut it."}
                          {CATEGORY_TIPS[firstFlagged.category] && <> Tip: {CATEGORY_TIPS[firstFlagged.category]}</>}
                        </p>
                      )}
                    </>

                  ) : (

                    <p className="financial-plan-priority-text">
                      All your spending categories are within their usual range. Keep it up.
                    </p>

                  )}

                </div>

              </li>

              <li className={`financial-plan-priority ${savingsLevel === "Low" ? "financial-plan-priority-warning" : ""}`}>

                <span className={`section-icon-badge ${savingsLevel === "Low" ? "section-icon-badge-warning" : "section-icon-badge-accent"}`}>
                  <span className="material-symbols-outlined" aria-hidden="true">savings</span>
                </span>

                <div className="financial-plan-priority-body">

                  <span className="financial-plan-priority-label">Priority 2 · Savings</span>

                  <p className="financial-plan-priority-text">
                    {savingsLevel === "Low" && featureRanges.Savings_Rate ? (
                      <>Try to save at least <strong>{formatCurrency(featureRanges.Savings_Rate.q25 * income)} a month</strong>.</>
                    ) : (
                      <>Keep saving <strong>{formatCurrency(result.spending_plan.savings.current_amount)} a month</strong>.</>
                    )}
                  </p>

                  <p className="financial-plan-priority-note">
                    {savingsLevel === "Low"
                      ? `You plan to save ${formatCurrency(result.spending_plan.savings.current_amount)} (${formatPercent1(result.spending_plan.savings.current_rate)} of your income)`
                      : `That's ${formatPercent1(result.spending_plan.savings.current_rate)} of your income`}
                    {usualRange("Savings_Rate") ? (
                      savingsLevel === "High"
                        ? `, more than most people, who save ${usualRange("Savings_Rate")}. Great job, keep it going.`
                        : savingsLevel === "Low"
                          ? `, while most people save ${usualRange("Savings_Rate")}. Even a small increase builds a safety buffer.`
                          : `, in line with most people (${usualRange("Savings_Rate")}).`
                    ) : "."}
                  </p>

                </div>

              </li>

              <li className="financial-plan-priority">

                <span className="section-icon-badge section-icon-badge-accent">
                  <span className="material-symbols-outlined" aria-hidden="true">analytics</span>
                </span>

                <div className="financial-plan-priority-body">

                  <span className="financial-plan-priority-label">Priority 3 · Monitoring</span>

                  <p className="financial-plan-priority-text">
                    Keep an eye on your total spending and your spending on needs each month.
                  </p>

                  <p className="financial-plan-priority-note">
                    Right now you spend{" "}
                    <strong>{formatCurrency(result.features.Expense_Ratio * income)}</strong>{" "}
                    ({formatPercent1(result.features.Expense_Ratio)} of your income) in total
                    {usualRange("Expense_Ratio") && ` (most people spend ${usualRange("Expense_Ratio")})`}, and{" "}
                    <strong>{formatCurrency(result.features.Essential_Spending_Ratio * income)}</strong>{" "}
                    ({formatPercent1(result.features.Essential_Spending_Ratio)}) on needs
                    such as rent, groceries, bills and healthcare
                    {usualRange("Essential_Spending_Ratio") && ` (most people spend ${usualRange("Essential_Spending_Ratio")})`}.
                    Run this analysis again next month to see how it changes.
                  </p>

                </div>

              </li>

            </ol>

          </>

        )}

      </div>


      {/* =================================================
          Suggested Plan Modal - preview, then either a
          Simulate Only readout or an Apply confirmation.
          Nothing here calls the backend except the "Apply
          Changes" step of the confirm screen - previewing
          and simulating are pure arithmetic on numbers the
          one real analysis already returned.
          ================================================= */}

      {planModalStep && (

        <div className="modal-overlay" onClick={() => !applyingBudget && setPlanModalStep(null)}>

          <div className="modal-card" onClick={(event) => event.stopPropagation()}>

            {planModalStep === "preview" && (

              <>

                <h3 className="modal-title">
                  <span className="section-icon-badge section-icon-badge-accent">
                    <span className="material-symbols-outlined" aria-hidden="true">lightbulb</span>
                  </span>
                  Suggested Plan Preview
                </h3>

                <p className="section-description">
                  This is a planning scenario based on your{" "}
                  {month ? formatMonthLabel(month) : "current"} spending.
                </p>

                <ul className="plan-preview-list">

                  {reducibleCategories.map((item) => {

                    const meta = categoryDisplay(item.category);

                    return (

                      <li className="plan-preview-row" key={item.category}>
                        <span className="category-label-with-icon"><CategoryIcon category={item.category} size={24} />{meta.label}</span>
                        <span>
                          {formatCurrency(item.amount)} → {formatCurrency(item.suggested_amount)}
                        </span>
                      </li>

                    );

                  })}

                  <li className="plan-preview-row plan-preview-row-savings">
                    <span><span className="material-symbols-outlined inline-icon" aria-hidden="true">savings</span> Savings</span>
                    <span>
                      {formatCurrency(result.spending_plan.savings.current_amount)} →{" "}
                      {formatCurrency(result.spending_plan.savings.suggested_amount)}
                    </span>
                  </li>

                </ul>

                <p className="plan-preview-note plan-preview-note-with-icon">
                  <span className="material-symbols-outlined" aria-hidden="true">warning</span>
                  <span>Choose Simulate Scenario to preview this with
                  nothing changed, or Apply to Budget to actually
                  update your budget. Your transactions are never
                  changed either way.</span>
                </p>

                <div className="modal-actions">

                  <button
                    type="button"
                    className="predict-button secondary-button"
                    onClick={() => setPlanModalStep(null)}
                  >
                    Cancel
                  </button>

                  <button
                    type="button"
                    className="predict-button secondary-button"
                    onClick={() => setPlanModalStep("simulate")}
                  >
                    Simulate Scenario
                  </button>

                  <button
                    type="button"
                    className="predict-button"
                    onClick={() => setPlanModalStep("confirm")}
                    disabled={!userId}
                  >
                    Apply to Budget
                  </button>

                </div>

              </>

            )}

            {planModalStep === "simulate" && (

              <>

                <h3 className="modal-title">
                  <span className="section-icon-badge section-icon-badge-accent">
                    <span className="material-symbols-outlined" aria-hidden="true">search</span>
                  </span>
                  What-if Simulation
                </h3>

                <p className="section-description">
                  If you follow this suggested plan:
                </p>

                <ul className="plan-preview-list">

                  {reducibleCategories.map((item) => {

                    const meta = categoryDisplay(item.category);

                    return (

                      <li className="plan-preview-row" key={item.category}>
                        <span className="category-label-with-icon"><CategoryIcon category={item.category} size={24} />{meta.label}</span>
                        <span>
                          {formatCurrency(item.amount)} → {formatCurrency(item.suggested_amount)}
                        </span>
                      </li>

                    );

                  })}

                  <li className="plan-preview-row plan-preview-row-savings">
                    <span><span className="material-symbols-outlined inline-icon" aria-hidden="true">savings</span> Monthly Savings</span>
                    <span>
                      {formatCurrency(result.spending_plan.savings.current_amount)} →{" "}
                      {formatCurrency(result.spending_plan.savings.suggested_amount)}
                    </span>
                  </li>

                  <li className="plan-preview-row">
                    <span>Savings Rate</span>
                    <span>
                      {formatPercent1(result.spending_plan.savings.current_rate)} →{" "}
                      {formatPercent1(result.spending_plan.savings.suggested_rate)}
                    </span>
                  </li>

                  <li className="plan-preview-row">
                    <span>Expense Ratio</span>
                    <span>
                      {formatPercent1(result.features.Expense_Ratio)} →{" "}
                      {formatPercent1(result.spending_plan.projected.expense_ratio)}
                    </span>
                  </li>

                </ul>

                <p className="plan-preview-note plan-preview-note-with-icon">
                  <span className="material-symbols-outlined" aria-hidden="true">info</span>
                  <span>This is a simulation only. Your budget and
                  transactions will not be changed.</span>
                </p>

                <div className="modal-actions">

                  <button
                    type="button"
                    className="predict-button secondary-button"
                    onClick={() => setPlanModalStep(null)}
                  >
                    Close
                  </button>

                </div>

              </>

            )}

            {planModalStep === "confirm" && (

              <>

                <h3 className="modal-title">
                  <span className="section-icon-badge section-icon-badge-warning">
                    <span className="material-symbols-outlined" aria-hidden="true">warning</span>
                  </span>
                  Confirm Budget Update
                </h3>

                <PlanMonthPicker value={applyMonth} onChange={setApplyMonth} disabled={applyingBudget} />

                <ul className="plan-preview-list">

                  {reducibleCategories.map((item) => {

                    const meta = categoryDisplay(item.category);

                    return (

                      <li className="plan-preview-row" key={item.category}>
                        <span className="category-label-with-icon"><CategoryIcon category={item.category} size={24} />{meta.label}</span>
                        <span>
                          {formatCurrency(item.amount)} → <strong>{formatCurrency(item.suggested_amount)}</strong>
                        </span>
                      </li>

                    );

                  })}

                  <li className="plan-preview-row plan-preview-row-savings">
                    <span><span className="material-symbols-outlined inline-icon" aria-hidden="true">savings</span> Monthly Savings Target</span>
                    <span>
                      {formatCurrency(result.spending_plan.savings.current_amount)} →{" "}
                      <strong>{formatCurrency(result.spending_plan.savings.suggested_amount)}</strong>
                    </span>
                  </li>

                </ul>

                <p className="plan-preview-note">
                  These become your {formatMonthLabel(applyMonth)} budgets. Your existing
                  expense transactions will not be changed.
                </p>

                {applyBudgetError && (
                  <p className="form-error">{applyBudgetError}</p>
                )}

                <div className="modal-actions">

                  <button
                    type="button"
                    className="predict-button secondary-button"
                    onClick={() => setPlanModalStep(null)}
                    disabled={applyingBudget}
                  >
                    Cancel
                  </button>

                  <button
                    type="button"
                    className="predict-button"
                    onClick={handleApplyToBudget}
                    disabled={applyingBudget || !userId}
                  >
                    {applyingBudget ? "Applying..." : "Apply Changes"}
                  </button>

                </div>

              </>

            )}

          </div>

        </div>

      )}


    </>

  );

}

export default RecommendationsBody;
