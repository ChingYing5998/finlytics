import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";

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

/* CATEGORY_META covers the model's categories plus Miscellaneous. */
const categoryDisplay = (categoryName) =>
  CATEGORY_META[categoryName] || {
    icon: "📦",
    label: categoryName.replace(/_/g, " ")
  };

// Practical tips shown in each flagged category's recommendation, so the advice says what to
// actually do rather than only "review it".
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

// The discretionary ("wants") categories - the main source of unnecessary spending.
const WANT_CATEGORIES = ["Entertainment", "Eating_Out", "Miscellaneous"];

/* Which SHAP feature a flagged category's recommendation addresses. */
// The Miscellaneous row adds up the user's custom categories (e.g. Travel, Gifts) in AI Analysis,
// so budgets are set on those real categories.
const budgetItems = (items) => items.flatMap((item) =>
  item.breakdown && item.breakdown.some((part) => part.category !== "Miscellaneous")
    // Parts marked Essential aren't reduced, so their budget is left alone
    ? item.breakdown.filter((part) => part.suggested_amount < part.amount)
    : [item]
);

// Other spending made up only of categories the user marked Essential
const isEssentialOtherSpending = (item) =>
  item.category === "Miscellaneous" && item.status === "Review";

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

// Names which goal(s) paid for a category's savings-funded spending.
const describeSavingsFundedGoals = (goals) => {
  if (!goals || goals.length === 0) return "savings";

  if (goals.length === 1) return `${goals[0].name} savings`;

  return `${goals.length} savings goals`;
};

// Badge shown on each compact category tile in "Your Spending Categories".
const categoryTileBadge = (item) => {
  if (item.status === "Reduce") return { label: "Above Your Usual Range", className: "category-tile-badge-danger" };
  if (item.status === "Review") return { label: "Worth Reviewing", className: "category-tile-badge-warning" };
  if (item.status === "No Reference Range") return { label: "No Usual Range to Compare", className: "category-tile-badge-neutral" };
  if (item.level === "Low") return { label: "Below Your Usual Range", className: "category-tile-badge-neutral" };

  return { label: "Within Your Usual Range", className: "category-tile-badge-success" };
};

// Shared by Recommendations (a live result, with "Try Suggested Plan" and Before/After) and
// FinancialHistoryDetail (a past one - read only, so those two interactive pieces are hidden via
// interactive={false}).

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
  // null | "preview" | "simulate" | "confirm" - which step of the suggested-plan modal is showing,
  // if any.
  const [planModalStep, setPlanModalStep] = useState(null);
  // Which recommendation cards have their "Why?" details open
  const [openWhyKeys, setOpenWhyKeys] = useState([]);
  const toggleWhy = (key) => setOpenWhyKeys((keys) =>
    keys.includes(key) ? keys.filter((item) => item !== key) : [...keys, key]
  );
  const [applyingBudget, setApplyingBudget] = useState(false);
  const [applyBudgetMessage, setApplyBudgetMessage] = useState("");
  const navigate = useNavigate();
  const [applyBudgetError, setApplyBudgetError] = useState("");
  const [appliedThisSession, setAppliedThisSession] = useState(false);
  const [applyMonth, setApplyMonth] = useState(() => planMonthOptions().nextMonth);
  const [showAllCategories, setShowAllCategories] = useState(false);
  const [openOverflowKey, setOpenOverflowKey] = useState(null);

  /* Categories above their observed reference range. Essential/fixed categories such as Rent are
     flagged for review but should not be automatically reduced. */
  const flaggedCategories = result.spending_plan.categories.filter(
    (item) => item.status === "Reduce" || item.status === "Review"
  );

  const reducibleCategories = result.spending_plan.categories.filter(
    (item) => item.status === "Reduce"
  );

  // Which categories had spending paid from a savings goal this month (e.g. Travel funded from
  // China Trip).
  const savingsFundedByCategory = Object.fromEntries(
    (result.savings_funded_categories || []).map(
      (item) => [item.category, item]
    )
  );

  // The Miscellaneous row is made of custom categories, so look those up too.
  const savingsFundedFor = (item) =>
    savingsFundedByCategory[item.category]
    || (item.breakdown || []).map((part) => savingsFundedByCategory[part.category]).find(Boolean);

  // One compact recommendation card per flagged category (actionable - tinted), plus one generic
  // reassurance card for each of the 3 SHAP features that has no flagged category under it (e.g.
  // Savings_Rate never maps to a category, so it always gets a generic card unless every feature
  // already has an actionable one).
  const income = result.features.Income;

  // feature_ranges is the dataset Q25-Q75 behind each Low / Typical / High level, so the cards can
  // say what "usual" means.
  const featureRanges = result.feature_ranges || {};
  const usualRange = (feature) => featureRanges[feature]
    ? `${formatPercent1(featureRanges[feature].q25)} – ${formatPercent1(featureRanges[feature].q75)}`
    : null;

  // Savings can never be more than the income left after spending, so when the user spends more
  // than they earn, part of the money freed by the cuts first covers that gap (see
  // build_spending_plan).
  const overspendCovered = result.spending_plan.savings.total_redirected
    - (result.spending_plan.savings.suggested_amount - result.spending_plan.savings.current_amount);

  // For the 3 priorities shown when there's nothing to cut
  const savingsLevel = result.feature_levels?.Savings_Rate;
  const firstFlagged = flaggedCategories[0];

  // ---- Priority 1-3, shown when no spending reductions are suggested (backend/report.py builds
  // the same text for the PDF) ----
  const joinNames = (names) => names.length > 1
    ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`
    : names[0];

  const rangeComparison = (level) =>
    level === "Low" ? "below" : level === "High" ? "above" : "within";

  const spendingPriority = (() => {
    if (!firstFlagged) {
      return {
        label: "Priority 1 · Spending", icon: "check_circle", success: true,
        title: "No Spending Above the Usual Range",
        description: "None of your spending categories is above its usual range. Keep following your current spending habits."
      };
    }
    const label = categoryDisplay(firstFlagged.category).label;
    const lower = label.toLowerCase();
    const title = `Review Your ${joinNames(flaggedCategories.map((item) => categoryDisplay(item.category).label))} Spending`;
    if (!firstFlagged.has_reference_range) {
      return {
        label: "Priority 1 · Spending", icon: "warning", warning: true, title,
        description: `Your monthly ${lower} spending is ${formatCurrency(firstFlagged.amount)} (${formatPercent1(firstFlagged.percent_of_income)} of income). There is no usual range to compare it with, so check whether it is a one-time or recurring cost.`
      };
    }
    const usualMax = firstFlagged.reference_range.q75 * income;
    const needs = firstFlagged.category === "Healthcare" ? "healthcare needs" : "essential needs";
    return {
      label: "Priority 1 · Spending", icon: "warning", warning: true, title,
      description: `Your monthly ${lower} spending is ${formatCurrency(firstFlagged.amount)}, which is ${formatCurrency(Math.max(firstFlagged.amount - usualMax, 0))} above the usual upper range of ${formatCurrency(usualMax)}.`
        + (firstFlagged.is_essential || isEssentialOtherSpending(firstFlagged)
          ? ` Consider reviewing these expenses where possible without compromising your ${needs}. No automatic reduction is applied to essential expenses.`
          : "")
    };
  })();

  const savingsPriority = (() => {
    const amount = result.spending_plan.savings.current_amount;
    const range = featureRanges.Savings_Rate;
    const low = savingsLevel === "Low";
    const usual = range ? ` the usual range of ${formatCurrency(range.q25 * income)} – ${formatCurrency(range.q75 * income)}` : null;
    return {
      label: "Priority 2 · Savings", icon: "savings", warning: low,
      title: low ? "Increase Your Monthly Savings Target" : "Maintain Your Monthly Savings Target",
      description: `Your monthly savings target is ${formatCurrency(amount)} (${formatPercent1(result.spending_plan.savings.current_rate)} of income)`
        + (usual ? `, which is ${rangeComparison(savingsLevel)}${usual}.` : ".")
        + (low && range
          ? ` Try to save at least ${formatCurrency(range.q25 * income)} a month to build a stronger financial buffer.`
          : " Continue maintaining this target to support your financial goals.")
    };
  })();

  const monitoringPriority = (() => {
    const totalLevel = result.feature_levels?.Expense_Ratio || "Typical";
    const needsLevel = result.feature_levels?.Essential_Spending_Ratio || "Typical";
    const comparison = totalLevel === needsLevel
      ? `Both are ${rangeComparison(totalLevel)} their usual ranges.`
      : `Total spending is ${rangeComparison(totalLevel)} its usual range, and essential spending is ${rangeComparison(needsLevel)} its usual range.`;
    return {
      label: "Priority 3 · Monitoring", icon: "analytics",
      title: "Monitor Your Monthly Spending",
      description: `Your total spending is ${formatCurrency(result.features.Expense_Ratio * income)}, while essential spending is ${formatCurrency(result.features.Essential_Spending_Ratio * income)}. `
        + (result.feature_levels ? `${comparison} ` : "")
        + "Continue monitoring your expenses and review your spending behaviour each month."
    };
  })();

  const planPriorities = [spendingPriority, savingsPriority, monitoringPriority];

  // The same ratios in RM (each one is a share of monthly income), as a percentage alone is hard
  // to picture.
  const ratioInRM = (ratio) => formatCurrency(ratio * income);
  const usualRangeInRM = (feature) => featureRanges[feature] && income > 0
    ? `${ratioInRM(featureRanges[feature].q25)} – ${ratioInRM(featureRanges[feature].q75)}`
    : null;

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
      // How far over its usual range this category is, in percentage points of income.
      excess: item.has_reference_range
        ? item.percent_of_income - item.reference_range.q75
        : item.percent_of_income,
      // One short line shown on the card itself Same layout as the savings / expense ratio cards:
      // what you spent, then the usual range (and how far over) underneath.
      summary: (
        <>
          You spent <strong>{formatCurrency(item.amount)}</strong> ({formatPercent1(item.percent_of_income)} of income)
          {item.has_reference_range && (
            <span className="rec-card-usual">
              Most people with your income: {formatCurrency(item.reference_range.q25 * income)} – {formatCurrency(item.reference_range.q75 * income)}
              {" · "}
              <span className="rec-card-over">
                {formatCurrency(Math.max(item.amount - item.reference_range.q75 * income, 0))} over
              </span>
            </span>
          )}
        </>
      ),
      description: item.has_reference_range ? (
        <>
          {/* The key line already has the amounts; this only says what "usual" is based on. */}
          The range is what most people with a similar income spend on {meta.label.toLowerCase()}.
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
          <span className="material-symbols-outlined inline-icon savings-funded-mark" aria-hidden="true">savings</span> On top of this, {formatCurrency(savingsFunded.amount)}{" "}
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
        CATEGORY_TIPS[item.category] || "Look for cheaper options for this cost where practical."
      ) : (
        CATEGORY_TIPS[item.category] || `Consider setting a lower monthly budget for ${meta.label.toLowerCase()}.`
      ),
      // Extra detail, shown only under "Why?" so the card stays short
      whyExtra: isEssentialOtherSpending(item) ? (
        <>The categories in it are marked Essential, so it isn&apos;t part of the cuts. You can change this in Settings.</>
      ) : item.category === "Miscellaneous" && (item.breakdown || []).some((part) => part.spending_type === "Essential") ? (
        <>Only the categories marked Discretionary are reduced; the ones marked Essential are kept as they are.</>
      ) : !item.has_reference_range ? null : item.is_essential ? (
        item.category !== "Rent" && (
          <>This is a need, so it isn&apos;t part of the cuts. If you can bring it down to the usual{" "}
          {formatCurrency(item.reference_range.q75 * income)}, you would have{" "}
          {formatCurrency(Math.max(item.amount - item.reference_range.q75 * income, 0))} more each month.</>
        )
      ) : goal ? (
        <>
          Part of this is linked to your {goal.name} goal ({formatCurrency(goal.remaining_amount)}{" "}
          left to save), so check that goal before cutting it.
        </>
      ) : null,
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
      lowerLabel: "planned savings",
      recommendationText: "Continue maintaining your current savings target. You may consider setting a specific goal to stay consistent.",
      Low: {
        title: "Increase Your Savings Target",
        recommendationText: "Try to raise your monthly savings target towards the typical range. Even a small increase builds a stronger financial buffer."
      }
    },
    Expense_Ratio: {
      icon: "receipt_long",
      title: "Keep Your Total Spending in Check",
      lowerLabel: "total spending",
      recommendationText: "Continue monitoring your discretionary spending to stay within a healthy range.",
      High: {
        title: "Reduce Your Total Spending",
        recommendationText: "Your total spending is high for your income. Review your spending across categories to find where you can cut back."
      }
    },
    Essential_Spending_Ratio: {
      icon: "home",
      title: "Keep an Eye on Your Needs",
      lowerLabel: "spending on needs",
      recommendationText: "Continue monitoring your essential expenses (e.g., rent, groceries, transport) and keep enough income available for your savings goals.",
      High: {
        title: "Review Your Spending on Needs",
        recommendationText: "A large share of your income goes to essential costs. Review recurring commitments such as housing and utilities where practical."
      }
    }
  };

  // Low / Typical / High against the dataset range, sent by the backend.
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

  const FEATURE_AMOUNT_LEAD = {
    Savings_Rate: "You plan to save",
    Expense_Ratio: "You spent",
    Essential_Spending_Ratio: "You spent on essentials"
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
      summary: (
        <>
          {/* RM first (easy to picture), % of income after it. The usual range is shown in RM
             too. */}
          {income > 0 ? (
            <>
              {FEATURE_AMOUNT_LEAD[feature]} <strong>{formatCurrency(value * income)}</strong>
              {" "}({formatPercent1(value)} of income)
            </>
          ) : (
            <>Your {meta.lowerLabel}: <strong>{formatPercent1(value)}</strong> of income</>
          )}
          {usualRange(feature) && (
            <span className="rec-card-usual">
              Most people with your income: {income > 0 ? usualRangeInRM(feature) : usualRange(feature)}
            </span>
          )}
        </>
      ),
      whyExtra: null,
      icon: meta.icon,
      title: meta.title,
      badgeLabel: wording.badge,
      // The ★ goes on the top SHAP factor's card even when it's good news (e.g. a high savings
      // rate made the result Healthy).
      isTopShapDriver: isTop,
      excess: 0,
      description: (
        <>
          Your {meta.lowerLabel} is {formatPercent1(value)} of your income, which is {wording.phrase}
          {isTop ? (
            <> and was the strongest factor in your {result.spending_behaviour} classification.</>
          ) : (
            <>.</>
          )}
          {level === "Low" && feature !== "Savings_Rate" && (
            <> Spending below the usual range is not a problem; it is shown for comparison only.</>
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

  // Showing every flagged category as a full card gets overwhelming once more than a few are above
  // range.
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

  // Several cards can address the top SHAP feature (e.g. two essential categories); only the
  // highest-priority one gets the label.
  const topPriorityKey = sortedRecommendationCards.find((card) => card.isTopShapDriver)?.key;

  // Flagged categories bumped out of the top cards still need to be visible somewhere on this
  // page, just not as full cards - listed compactly below instead.
  const overflowFlaggedCards = sortedRecommendationCards
    .slice(CARD_LIMIT)
    .filter((card) => card.flagged);

  // ---- Unnecessary spending (wants) summary ----
  const wantItems = result.spending_plan.categories.filter(
    (item) => WANT_CATEGORIES.includes(item.category) && item.reference_range
      && !isEssentialOtherSpending(item)
  );
  const wantsTotal = wantItems.reduce((sum, item) => sum + item.amount, 0);
  // Sum of each category's own excess, so a category under its usual amount can't cancel out one
  // that is over it (matches the cards below).
  const wantsExcess = wantItems.reduce(
    (sum, item) => sum + Math.max(item.amount - item.reference_range.q75 * income, 0),
    0
  );

  // ---- Overview counts ----
  const needsAttentionCount = flaggedCategories.length;
  const withinRangeCount = result.spending_plan.categories.filter((item) => item.status === "Maintain").length;
  const specialNoteCount = result.spending_plan.categories.filter((item) => !item.has_reference_range).length;

  // Only categories with spending: an RM0 category would otherwise be labelled "Below Your Usual
  // Range", which is misleading.
  const spentCategories = result.spending_plan.categories.filter((item) => item.amount > 0);
  const visibleCategories = showAllCategories
    ? spentCategories
    : spentCategories.slice(0, 6);

  // Only ever writes category budgets + the monthly savings target.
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
            budget_amount: Math.round(item.suggested_amount * 100) / 100
          })
        })
      ));

      await apiRequest("/savings-goal", {
        method: "PUT",
        body: JSON.stringify({
          user_id: userId,
          monthly_savings_target: Math.round(result.spending_plan.savings.suggested_amount * 100) / 100
        })
      });

      setAppliedThisSession(true);
      setApplyBudgetMessage(`Applied to your ${formatMonthLabel(applyMonth)} budget.`);
      // Show a success screen with a button to that month's budget, instead of just closing (the
      // message was easy to miss).
      setPlanModalStep("done");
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

                  return (
                    <div className="unnecessary-card" key={item.category}>
                      <div className="unnecessary-card-header">
                        <h4 className="category-label-with-icon"><CategoryIcon category={item.category} size={28} />{meta.label}</h4>
                        <span className={`unnecessary-card-amount ${above > 0 ? "unnecessary-card-amount-over" : ""}`}>
                          {formatCurrency(item.amount)}
                          <span className="unnecessary-card-amount-label">spent this month</span>
                        </span>
                      </div>

                      {/* Just the key facts: the usual limit and how far over */}
                      <p className="unnecessary-card-compare">
                        Most people with your income: up to <strong>{formatCurrency(usualMax)}</strong>
                        {above > 0
                          ? <> · <span className="unnecessary-card-over">{formatCurrency(above)} over</span></>
                          : <> · <span className="unnecessary-card-ok">within range</span></>}
                      </p>
                      {above <= 0 && (
                        <p className="unnecessary-card-keep">
                          <span className="material-symbols-outlined" aria-hidden="true">check_circle</span>
                          Good, keep it at this level.
                        </p>
                      )}

                      {item.status === "Reduce" && (
                        <div className="unnecessary-card-tip">
                          <span className="material-symbols-outlined" aria-hidden="true">lightbulb</span>
                          <div>
                            <p className="unnecessary-card-tip-title">Next month</p>
                            <p>
                              Spend <strong>{formatCurrency(item.suggested_amount)}</strong> (25% less)
                              and save <strong>{formatCurrency(item.redirected_amount)}</strong>.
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
          Up to 3 suggestions, most important first.
          {recommendationCards.some((card) => card.key === topPriorityKey) && (
            <> <span className="material-symbols-outlined inline-icon" aria-hidden="true">star</span> marks the one that affected your {result.spending_behaviour} result the most.</>
          )}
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

              {/* Short version: one key line and one tip. The full explanation stays one tap
                 away under "Why?". */}
              <p className="rec-card-summary">{card.summary}</p>
              <p className="rec-card-tip">
                <span className="material-symbols-outlined label-icon" aria-hidden="true">lightbulb</span>
                <span>{card.recommendationText}</span>
              </p>
              {card.key === topPriorityKey && (
                <p className="flag-card-shap-relevance">
                  <span className="material-symbols-outlined label-icon" aria-hidden="true">star</span>Biggest factor in your result (SHAP)
                </p>
              )}

              <button
                type="button"
                className="rec-card-why-toggle"
                aria-expanded={openWhyKeys.includes(card.key)}
                onClick={() => toggleWhy(card.key)}
              >
                {openWhyKeys.includes(card.key) ? "Hide details ▴" : "Why? ▾"}
              </button>
              {openWhyKeys.includes(card.key) && (
                <div className="rec-card-why">
                  <p className="rec-card-description">{card.description}</p>
                  {card.whyExtra && <p className="rec-card-description">{card.whyExtra}</p>}
                  {card.savingsFundedNote && (
                    <p className="section-description">{card.savingsFundedNote}</p>
                  )}
                </div>
              )}

              {card.footer && (
                <div className="rec-card-footer">
                  <div>
                    <p className="rec-card-footer-label">Try spending</p>
                    <p className="rec-card-footer-value">
                      {formatCurrency(card.footer.suggested)}/month
                      {card.footer.redirected > 0 && <span className="rec-card-footer-note"> (25% less)</span>}
                    </p>
                  </div>
                  {card.footer.redirected > 0 && (
                    <div>
                      <p className="rec-card-footer-label">Extra you can save</p>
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
                  <li className={`rec-overflow-item ${isOpen ? "rec-overflow-item-open" : ""}`} key={card.key}>
                    <button
                      type="button"
                      className="rec-overflow-row rec-overflow-toggle"
                      onClick={() => setOpenOverflowKey(isOpen ? null : card.key)}
                      aria-expanded={isOpen}
                    >
                      <span className="rec-overflow-label">
                        {typeof card.icon === "string" ? (
                          <span className="category-icon" style={{ "--category-colour": "var(--accent)", width: 28, height: 28 }} aria-hidden="true">
                            <span className="material-symbols-outlined" style={{ fontSize: 17 }}>{card.icon}</span>
                          </span>
                        ) : card.icon}
                        {meta.label}
                      </span>
                      <span className="rec-overflow-right">
                        <span className="status-badge status-badge-danger">{card.badgeLabel}</span>
                        <span className="material-symbols-outlined rec-overflow-chevron" aria-hidden="true">expand_more</span>
                      </span>
                    </button>
                    {isOpen && (
                      <div className="rec-overflow-details">
                        {/* Same layout as the Top Recommendations cards: key line, tip, details,
                           then the amounts. */}
                        <p className="rec-card-summary">{card.summary}</p>
                        <p className="rec-card-tip">
                          <span className="material-symbols-outlined label-icon" aria-hidden="true">lightbulb</span>
                          <span>{card.recommendationText}</span>
                        </p>

                        {/* Same as the top cards: details behind "Why?" */}
                        <button
                          type="button"
                          className="rec-card-why-toggle"
                          aria-expanded={openWhyKeys.includes(card.key)}
                          onClick={() => toggleWhy(card.key)}
                        >
                          {openWhyKeys.includes(card.key) ? "Hide details ▴" : "Why? ▾"}
                        </button>
                        {openWhyKeys.includes(card.key) && (
                          <div className="rec-card-why">
                            <p className="rec-card-description">{card.description}</p>
                            {card.whyExtra && <p className="rec-card-description">{card.whyExtra}</p>}
                            {card.savingsFundedNote && (
                              <p className="section-description">{card.savingsFundedNote}</p>
                            )}
                          </div>
                        )}

                        {card.footer && (
                          <div className="rec-card-footer">
                            <div>
                              <p className="rec-card-footer-label">Try spending</p>
                              <p className="rec-card-footer-value">
                                {formatCurrency(card.footer.suggested)}/month
                                {card.footer.redirected > 0 && <span className="rec-card-footer-note"> (25% less)</span>}
                              </p>
                            </div>
                            {card.footer.redirected > 0 && (
                              <div>
                                <p className="rec-card-footer-label">Extra you can save</p>
                                <p className="rec-card-footer-value rec-card-footer-value-success">
                                  {formatCurrency(card.footer.redirected)}/month
                                </p>
                              </div>
                            )}
                          </div>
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
          {spentCategories.length > 6 && (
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
          people with the same monthly money usually spend. Categories with no
          spending are not shown.
          {spentCategories.some((item) => categoryTileBadge(item).label === "Below Your Usual Range") && (
            <> &ldquo;Below Your Usual Range&rdquo; is not a problem: it only means you spent less
            than most people with your income.</>
          )}
        </p>
        {spentCategories.length === 0 && (
          <p className="section-description">No spending was recorded this month.</p>
        )}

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
            <span className="material-symbols-outlined inline-icon savings-funded-mark" aria-hidden="true">savings</span> marks a category with additional savings-funded spending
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
          Suggested Financial Plan
        </h3>
        {applyBudgetMessage && (
          <>
            <p className="section-description plan-apply-message"><span className="material-symbols-outlined inline-icon inline-icon-inherit" aria-hidden="true">check_circle</span> {applyBudgetMessage}</p>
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
              This plan suggests adjustments to discretionary spending to help reduce
              your expenses and increase potential savings. Essential expenses remain
              unchanged, but those above their usual ranges are highlighted for review.
            </p>
            <table className="data-table plan-table">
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
                {result.spending_plan.categories.filter((item) => item.amount > 0).map((item) => {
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
                          ? <span className="plan-review-cell">Review spending*</span>
                          : formatCurrency(item.suggested_amount)
                        }
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {result.spending_plan.categories.some((item) => item.status === "Review") && (
              <p className="section-description plan-review-footnote">
                * An essential expense above its usual range. It is not reduced
                automatically, so check it yourself and change it if you can.
              </p>
            )}

            <div className="plan-summary plan-summary-highlight">
              <p className="plan-summary-title">If you follow this plan:</p>
              <p>
                Money freed from discretionary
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
              {result.spending_plan.savings.suggested_amount < (result.features.Desired_Savings || 0) - 0.005 && (
                <p className="plan-summary-note">
                  This is the savings you can reach with this plan, not your full{" "}
                  {formatCurrency(result.features.Desired_Savings)} savings target.
                </p>
              )}

              {overspendCovered > 0.005 && (
                <p className="plan-summary-note">
                  {formatCurrency(overspendCovered)} of the money freed first covers
                  spending above your income, so your savings go up by{" "}
                  {formatCurrency(result.spending_plan.savings.suggested_amount - result.spending_plan.savings.current_amount)}.
                </p>
              )}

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
                Share of income spent:{" "}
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

            {/* Quick Analysis has its own Predict with Suggested Plan preview (onPredictPlan),
               so it doesn't get this button too. */}
            {/* A Quick Analysis plan can't be applied: its amounts were typed in, not this
               month's real spending, and its single "Other Spending" amount has no category to
               budget. */}
            {!interactive && userId && !result.analysed_month && reducibleCategories.length > 0 && (
              <div className="plan-quick-note">
                <span className="material-symbols-outlined" aria-hidden="true">info</span>
                <p>
                  This plan is based on amounts you entered in Quick Analysis, so it can&apos;t be
                  applied to your budget.{" "}
                  <Link to="/monthly-analysis">Run a Monthly Analysis</Link> to get a plan you can apply.
                </p>
              </div>
            )}

            {(interactive || (userId && !onPredictPlan && result.analysed_month)) && reducibleCategories.length > 0 && (
              <>
                <button
                  type="button"
                  className="predict-button try-plan-button"
                  onClick={() => setPlanModalStep("preview")}
                  disabled={loading}
                >

                  {appliedThisSession
                    ? "Review Suggested Plan"
                    : "Try Suggested Plan"
                  }
                </button>
                <p className="section-description">
                  Opens a preview of these changes first. Then choose <strong>Simulate Scenario</strong>{" "}
                  to see the effect without saving anything, or <strong>Apply to Budget</strong> to save
                  the suggested amounts as your budget limits. Your transactions are never changed.
                </p>
              </>
            )}
          </>
        ) : (
          <>
            {/* No reductions: 3 short priorities instead of the cuts table */}
            <p className="section-description">
              Your discretionary spending is within the usual ranges, so no automatic
              reductions are suggested. Instead, focus on maintaining your savings target,
              reviewing essential expenses where appropriate, and monitoring your monthly spending.
            </p>
            <ol className="financial-plan-priorities">
              {planPriorities.map((priority) => (
                <li
                  key={priority.label}
                  className={`financial-plan-priority ${priority.warning ? "financial-plan-priority-warning" : priority.success ? "financial-plan-priority-success" : ""}`}
                >
                  <span className={`section-icon-badge ${priority.warning ? "section-icon-badge-warning" : priority.success ? "section-icon-badge-success" : "section-icon-badge-accent"}`}>
                    <span className="material-symbols-outlined" aria-hidden="true">{priority.icon}</span>
                  </span>
                  <div className="financial-plan-priority-body">
                    <span className="financial-plan-priority-label">{priority.label}</span>
                    <p className="financial-plan-priority-text">{priority.title}</p>
                    <p className="financial-plan-priority-note">{priority.description}</p>
                  </div>
                </li>
              ))}
            </ol>
          </>
        )}
      </div>

      {/* =================================================
         Suggested Plan Modal - preview, then either a
         =================================================
         Simulate Only readout or an Apply confirmation. */}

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
                  <span>Select <strong>Simulate Scenario</strong> to preview the suggested
                  changes without updating your budget, or <strong>Apply to Budget</strong> to
                  save the changes. Your existing transactions will remain unchanged.</span>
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
                    <span>Share of Income Spent</span>
                    <span>
                      {formatPercent1(result.features.Expense_Ratio)} →{" "}
                      {formatPercent1(result.spending_plan.projected.expense_ratio)}
                    </span>
                  </li>
                </ul>
                <p className="plan-preview-note plan-preview-note-with-icon">
                  <span className="material-symbols-outlined" aria-hidden="true">info</span>
                  <span>This is a preview only. Your budget and existing
                  transactions will remain unchanged.</span>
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
                  The suggested amounts will be applied to your {formatMonthLabel(applyMonth)} budget.
                  Only the categories above and your savings target change. Your existing
                  transactions will remain unchanged.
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

            {planModalStep === "done" && (
              <>
                <h3 className="modal-title">
                  <span className="section-icon-badge section-icon-badge-success">
                    <span className="material-symbols-outlined" aria-hidden="true">check_circle</span>
                  </span>
                  Plan Applied
                </h3>
                <p className="section-description">
                  Your {formatMonthLabel(applyMonth)} budget and monthly savings target of{" "}
                  {formatCurrency(result.spending_plan.savings.suggested_amount)} have been updated
                  successfully. Your existing transactions remain unchanged.
                </p>
                <div className="modal-actions">
                  <button
                    type="button"
                    className="predict-button secondary-button"
                    onClick={() => setPlanModalStep(null)}
                  >
                    Stay Here
                  </button>
                  <button
                    type="button"
                    className="predict-button"
                    onClick={() => navigate("/budgets", { state: { month: applyMonth } })}
                  >
                    View {formatMonthLabel(applyMonth)} Budget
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
