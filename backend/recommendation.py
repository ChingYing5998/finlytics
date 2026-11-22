# ==========================================================
# recommendation.py
# ==========================================================

import os
import joblib


# ==========================================================
# Load recommendation reference values
# ==========================================================

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# models/deployment (older notebook runs saved it straight into models/)
MODEL_DIR = next(
    (
        path for path in (
            os.path.join(BASE_DIR, "models", "deployment"),
            os.path.join(BASE_DIR, "models")
        )
        if os.path.exists(os.path.join(path, "recommendation_reference.pkl"))
    ),
    os.path.join(BASE_DIR, "models", "deployment")
)

REFERENCE_PATH = os.path.join(
    MODEL_DIR,
    "recommendation_reference.pkl"
)

recommendation_reference = joblib.load(
    REFERENCE_PATH
)

# Feature Set E: the app's Expense_Ratio and Essential_Spending_Ratio hold the notebook's "_All"
# values (see preprocessing.py), so they are compared with the "_All" reference ranges.
for _short_name, _all_name in (
    ("Expense_Ratio", "Expense_Ratio_All"),
    ("Essential_Spending_Ratio", "Essential_Spending_Ratio_All")
):
    if _all_name in recommendation_reference:
        recommendation_reference[_short_name] = recommendation_reference[_all_name]


# ==========================================================
# Reference ranges for the Feature Set E commitments
# ==========================================================
# Healthcare, Education, Insurance and Loan_Repayment are needs in Feature Set E, so each is
# compared with its own Q25-Q75 range from the training data (same 80/20 split as the notebook).

COMMITMENT_CATEGORIES = ["Healthcare", "Education", "Insurance", "Loan_Repayment"]

PAYERS_ONLY = ["Education", "Loan_Repayment"]

DATASET_PATH = os.path.join(
    BASE_DIR,
    "dataset",
    "Indian Personal Finance and Spending Habits.csv"
)

_commitment_references = None


def commitment_references():

    global _commitment_references

    if _commitment_references is not None:
        return _commitment_references

    # The notebook saves all eleven category ranges in recommendation_reference.pkl (e.g.
    # "Healthcare_Ratio"), so they are used when present.
    saved = {
        category: recommendation_reference.get(f"{category}_Ratio")
        for category in COMMITMENT_CATEGORIES + ["Miscellaneous"]
    }

    if all(saved.values()):
        _commitment_references = {
            category: {
                "q25": float(values["q25"]),
                "median": float(values.get("median", (values["q25"] + values["q75"]) / 2)),
                "q75": float(values["q75"])
            }
            for category, values in saved.items()
        }
        return _commitment_references

    import pandas as pd
    from sklearn.model_selection import train_test_split

    train_df, _ = train_test_split(
        pd.read_csv(DATASET_PATH),
        test_size=0.2,
        random_state=42
    )

    _commitment_references = {}

    for category in COMMITMENT_CATEGORIES:

        amounts = train_df[category]

        if category in PAYERS_ONLY:
            amounts = amounts[amounts > 0]

        ratios = amounts / train_df.loc[amounts.index, "Income"]

        _commitment_references[category] = {
            "q25": float(ratios.quantile(0.25)),
            "median": float(ratios.quantile(0.5)),
            "q75": float(ratios.quantile(0.75))
        }

    # Miscellaneous (Other spending) gets its own Q25-Q75 range from the same training split.
    misc_ratios = train_df["Miscellaneous"] / train_df["Income"]

    _commitment_references["Miscellaneous"] = {
        "q25": float(misc_ratios.quantile(0.25)),
        "median": float(misc_ratios.quantile(0.5)),
        "q75": float(misc_ratios.quantile(0.75))
    }

    return _commitment_references


# ==========================================================
# Formatting helpers
# ==========================================================

def format_currency(amount):
    return f"RM{amount:,.2f}"


def format_percent(ratio):
    return f"{ratio * 100:.1f}%"


def format_range(reference):
    return (
        f"{format_percent(reference['q25'])} – "
        f"{format_percent(reference['q75'])}"
    )


def format_reference(reference):
    return f"the reference range of {format_range(reference)} in the dataset"


# ==========================================================
# Determine feature level based on dataset reference values
# ==========================================================

def determine_level(feature, value):
    """Compare a user's feature value against the dataset Q25 and Q75 reference values."""

    reference = recommendation_reference[feature]

    q25 = reference["q25"]
    q75 = reference["q75"]

    if value < q25:
        return "Low"

    elif value > q75:
        return "High"

    else:
        return "Typical"


# ==========================================================
# Level of each model feature (for the recommendation cards)
# ==========================================================
# Low / Typical / High against the dataset Q25-Q75 range, so the frontend can say "below the
# typical range" instead of assuming a feature is fine whenever no spending category was flagged.

MODEL_FEATURES = [
    "Savings_Rate",
    "Expense_Ratio",
    "Essential_Spending_Ratio"
]


def feature_levels(profile):

    return {
        feature: determine_level(feature, profile[feature])
        for feature in MODEL_FEATURES
    }


# The Q25-Q75 range behind each level, so the frontend can tell the user what "usual" means (e.g.
# "most people save 6.7%-11.6%").
def feature_ranges():

    return {
        feature: {
            "q25": float(recommendation_reference[feature]["q25"]),
            "q75": float(recommendation_reference[feature]["q75"])
        }
        for feature in MODEL_FEATURES
    }


# ==========================================================
# Generate personalised recommendations
# ==========================================================

def generate_recommendations(
    spending_behaviour,
    profile,
    shap_explanation=None
):
    """Generate personalised, number-driven recommendations by comparing the user's own amounts and ratios against dataset reference quartiles (q25 / median / q75), instead of returning a fixed sentence per Low/Typical/High bucket."""

    # (text, driver) pairs - driver is the SHAP feature this recommendation is about, or None for
    # one that isn't tied to a specific model feature (e.g. the closing summary).
    scored_recommendations = []

    def add_recommendation(text, driver=None):
        scored_recommendations.append({"text": text, "driver": driver})

    income = profile["Income"]

    # ======================================================
    # Savings Rate
    # ======================================================

    savings_rate = profile["Savings_Rate"]
    savings_ref = recommendation_reference["Savings_Rate"]
    savings_level = determine_level("Savings_Rate", savings_rate)

    # When the savings plan and spending add up to more than income, the model uses only the
    # savings the user can afford (see preprocessing.py), so say so first.
    savings_label = "desired savings rate"

    if profile.get("Savings_Capped"):

        savings_label = "affordable savings rate"

        if profile["Affordable_Savings"] > 0:
            capped_message = (
                f"After your spending ({format_currency(profile['Total_Expenses'])}), only "
                f"{format_currency(profile['Affordable_Savings'])} of your income "
                f"({format_currency(income)}) is left, which is less than your "
                f"{format_currency(profile['Desired_Savings'])} savings target. So the "
                f"analysis counts your savings as {format_currency(profile['Affordable_Savings'])}. "
            )
        else:
            capped_message = (
                f"Your spending ({format_currency(profile['Total_Expenses'])}) is already more "
                f"than your income ({format_currency(income)}), so there is nothing left for "
                f"your {format_currency(profile['Desired_Savings'])} savings target. So the "
                f"analysis counts your savings as RM0.00. "
            )

        add_recommendation(
            capped_message +
            f"Reduce your spending or lower your savings target so that your plan "
            f"fits within your income.",
            driver="Savings_Rate"
        )

    if savings_level == "High":

        add_recommendation(
            f"Your {savings_label} of {format_percent(savings_rate)} is "
            f"above {format_reference(savings_ref)}. Maintaining this "
            f"savings target may support your current savings objective.",
            driver="Savings_Rate"
        )

    elif savings_level == "Low":

        shortfall = max(
            (savings_ref["q25"] - savings_rate) * income,
            0
        )

        add_recommendation(
            f"Your {savings_label} of {format_percent(savings_rate)} is "
            f"below {format_reference(savings_ref)}. Increasing your monthly "
            f"savings by about {format_currency(shortfall)} would bring "
            f"you into that range.",
            driver="Savings_Rate"
        )

    else:

        add_recommendation(
            f"Your {savings_label} of {format_percent(savings_rate)} "
            f"sits within {format_reference(savings_ref)}. Nudging it a "
            f"little higher would build an even stronger financial buffer.",
            driver="Savings_Rate"
        )

    # ======================================================
    # Lifestyle spending: Entertainment & Eating Out
    # ======================================================

    lifestyle_categories = [
        ("Entertainment", "Entertainment_Ratio", profile["Entertainment"]),
        ("Eating Out", "EatingOut_Ratio", profile["Eating_Out"])
    ]

    overspent_categories = []

    for label, feature, amount in lifestyle_categories:

        ratio = profile[feature]
        reference = recommendation_reference[feature]
        level = determine_level(feature, ratio)

        if level == "High":

            target_amount = reference["q75"] * income

            monthly_savings = max(amount - target_amount, 0)

            overspent_categories.append({
                "label": label,
                "ratio": ratio,
                "reference": reference,
                "amount": amount,
                "target_amount": target_amount,
                "monthly_savings": monthly_savings
            })

    overspent_categories.sort(
        key=lambda item: item["monthly_savings"],
        reverse=True
    )

    for item in overspent_categories[:2]:

        add_recommendation(
            f"{item['label']} is taking up {format_percent(item['ratio'])} "
            f"of your income ({format_currency(item['amount'])}/month) "
            f"— above {format_reference(item['reference'])}. Trimming it "
            f"to around {format_currency(item['target_amount'])}/month "
            f"would free up roughly "
            f"{format_currency(item['monthly_savings'])}/month, or "
            f"{format_currency(item['monthly_savings'] * 12)}/year.",
            driver="Expense_Ratio"
        )

    # ======================================================
    # Essential spending
    # ======================================================

    essential_ratio = profile["Essential_Spending_Ratio"]
    essential_ref = recommendation_reference["Essential_Spending_Ratio"]
    essential_level = determine_level(
        "Essential_Spending_Ratio",
        essential_ratio
    )

    if essential_level == "High":

        add_recommendation(
            f"Essential expenses account for {format_percent(essential_ratio)} "
            f"of your income, above {format_reference(essential_ref)}. "
            f"Review recurring commitments such as housing and utility "
            f"costs where practical.",
            driver="Essential_Spending_Ratio"
        )

    elif essential_level == "Low":

        add_recommendation(
            f"Essential expenses only take up "
            f"{format_percent(essential_ratio)} of your income — "
            f"below {format_reference(essential_ref)}. You have solid "
            f"flexibility here; consider directing part of that room "
            f"towards savings or long-term goals.",
            driver="Essential_Spending_Ratio"
        )

    # ======================================================
    # Overall expense ratio
    # ======================================================
    # Only surfaced when the categories above didn't already explain where the money is going.

    expense_ratio = profile["Expense_Ratio"]
    expense_ref = recommendation_reference["Expense_Ratio"]
    expense_level = determine_level("Expense_Ratio", expense_ratio)

    if (
        expense_level == "High"
        and not overspent_categories
        and essential_level != "High"
    ):

        add_recommendation(
            f"Your spending on essentials, eating out and entertainment "
            f"comes to {format_percent(expense_ratio)} of your income — "
            f"above {format_reference(expense_ref)}. "
            f"Review your spending across categories to identify where "
            f"you can cut back.",
            driver="Expense_Ratio"
        )

    # ======================================================
    # Behaviour-specific closing message
    # ======================================================

    closing_messages = {

        "Healthy": (
            "Your spending behaviour is classified as Healthy. Continue "
            "monitoring your spending and savings patterns each month to "
            "identify changes early."
        ),

        "Moderate": (
            "Overall, your spending behaviour is classified as Moderate. "
            "Acting on the points above would help move you towards a "
            "healthier profile."
        ),

        "Unhealthy": (
            "Overall, your spending behaviour is classified as Unhealthy. "
            "Prioritise the largest gaps above first, and consider "
            "setting a structured monthly budget."
        )
    }

    if spending_behaviour in closing_messages:

        add_recommendation(
            closing_messages[spending_behaviour]
        )

    # ======================================================
    # Rule-Mapping: prioritise the recommendation tied to the
    # single most influential SHAP feature
    # ======================================================
    # This is the explicit SHAP -> threshold rule -> recommendation link: whichever recommendation
    # above addresses the feature with the largest |SHAP value| is surfaced first and annotated,
    # rather than SHAP and the recommendation engine staying two unconnected outputs.

    top_feature = get_top_shap_feature(shap_explanation)

    if top_feature:

        prioritised = [
            item for item in scored_recommendations
            if item["driver"] == top_feature
        ]

        if prioritised:

            rest = [
                item for item in scored_recommendations
                if item["driver"] != top_feature
            ]

            for item in prioritised:
                item["text"] += " This was the strongest factor in your classification."

            scored_recommendations = prioritised + rest

    # ------------------------------------------------------
    # Remove duplicate recommendations
    # ------------------------------------------------------

    recommendations = list(
        dict.fromkeys(
            item["text"] for item in scored_recommendations
        )
    )

    return recommendations


# ==========================================================
# Build Personalised Spending Plan
# ==========================================================
# Every category the user entered is compared against its own reference band, computed from the
# training dataset for Rent, Groceries, Transport and Utilities in addition to the
# Entertainment/Eating Out bands already in recommendation_reference.pkl.

REDUCTION_FACTOR = 0.75

# Each row is (category, amount_key, reference_feature, is_essential); essential categories are
# flagged for "review" rather than "reduce".

CATEGORY_DEFINITIONS = [
    ("Rent", "Rent", "Rent_Ratio", True),
    ("Groceries", "Groceries", "Groceries_Ratio", True),
    ("Transport", "Transport", "Transport_Ratio", True),
    ("Utilities", "Utilities", "Utilities_Ratio", True),
    ("Eating_Out", "Eating_Out", "EatingOut_Ratio", False),
    ("Entertainment", "Entertainment", "Entertainment_Ratio", False)
]


def build_spending_plan(profile, miscellaneous_breakdown=None):

    income = profile["Income"]

    categories = []
    total_redirected = 0
    total_suggested_expenses = 0
    total_suggested_essential = 0

    for category, amount_key, reference_feature, is_essential in CATEGORY_DEFINITIONS:

        amount = profile[amount_key]
        percent_of_income = amount / income

        reference = recommendation_reference[reference_feature]

        reference_range = {
            "q25": reference["q25"],
            "q75": reference["q75"]
        }

        level = determine_level(reference_feature, percent_of_income)

        status = "Maintain"
        suggested_amount = amount
        redirected_amount = 0

        if level == "High":

            if is_essential:

                # Essential/fixed costs (Rent, Groceries, Transport, Utilities) are flagged for
                # the user to review, but never auto-reduced.
                status = "Review"

            else:

                status = "Reduce"

                suggested_amount = amount * REDUCTION_FACTOR

                redirected_amount = amount - suggested_amount

        total_redirected += redirected_amount
        total_suggested_expenses += suggested_amount

        if is_essential:
            total_suggested_essential += suggested_amount

        categories.append({
            "category": category,
            "amount": amount,
            "percent_of_income": percent_of_income,
            "status": status,
            "level": level,
            "is_essential": is_essential,
            "has_reference_range": True,
            "reference_range": reference_range,
            "suggested_amount": suggested_amount,
            "redirected_amount": redirected_amount
        })

    # ======================================================
    # Feature Set E commitments (Healthcare, Education, Insurance, Loan_Repayment)
    # ======================================================
    # Needs or fixed commitments with their own dataset range: a high one is flagged for review,
    # never given a cut.

    commitment_ranges = commitment_references()

    for category in COMMITMENT_CATEGORIES:

        amount = profile.get(category, 0)

        if amount <= 0:
            continue

        percent_of_income = amount / income
        reference_range = commitment_ranges[category]

        if percent_of_income > reference_range["q75"]:
            level = "High"
        elif percent_of_income < reference_range["q25"]:
            level = "Low"
        else:
            level = "Typical"

        total_suggested_expenses += amount
        total_suggested_essential += amount

        categories.append({
            "category": category,
            "amount": amount,
            "percent_of_income": percent_of_income,
            "status": "Review" if level == "High" else "Maintain",
            "level": level,
            "is_essential": True,
            "has_reference_range": True,
            "reference_range": reference_range,
            "suggested_amount": amount,
            "redirected_amount": 0
        })

    # ======================================================
    # Miscellaneous (Other spending)
    # ======================================================
    # Quick Analysis and AI Analysis are treated the same way: all other spending (one "Other
    # spending" amount in Quick Analysis, or the user's custom categories such as Travel in AI
    # Analysis) is added up into one Miscellaneous row and compared with the dataset's
    # Miscellaneous Q25-Q75 range.

    miscellaneous_amount = profile.get("Miscellaneous", 0)

    if miscellaneous_amount > 0:

        parts = [
            entry for entry in (miscellaneous_breakdown or [])
            if entry["amount"] > 0
        ] or [{"category": "Miscellaneous", "amount": miscellaneous_amount}]

        percent_of_income = miscellaneous_amount / income
        reference_range = commitment_ranges["Miscellaneous"]

        if percent_of_income > reference_range["q75"]:
            level = "High"
        elif percent_of_income < reference_range["q25"]:
            level = "Low"
        else:
            level = "Typical"

        status = "Maintain"
        suggested_amount = miscellaneous_amount
        redirected_amount = 0

        # Only the parts the user marked Discretionary can be cut.
        def _cuttable(part):
            return part.get("spending_type", "Discretionary") != "Essential"

        cuttable_amount = sum(part["amount"] for part in parts if _cuttable(part))

        if level == "High":
            if cuttable_amount > 0:
                status = "Reduce"
                redirected_amount = cuttable_amount * (1 - REDUCTION_FACTOR)
                suggested_amount = miscellaneous_amount - redirected_amount
            else:
                status = "Review"

        total_redirected += redirected_amount
        total_suggested_expenses += suggested_amount

        categories.append({
            "category": "Miscellaneous",
            "amount": miscellaneous_amount,
            "percent_of_income": percent_of_income,
            "status": status,
            "level": level,
            "is_essential": False,
            "has_reference_range": True,
            "reference_range": reference_range,
            "suggested_amount": suggested_amount,
            "redirected_amount": redirected_amount,
            "breakdown": [
                {
                    "category": part["category"],
                    "amount": part["amount"],
                    "spending_type": part.get("spending_type", "Discretionary"),
                    "suggested_amount": (
                        part["amount"] * REDUCTION_FACTOR
                        if status == "Reduce" and _cuttable(part) else part["amount"]
                    )
                }
                for part in parts
            ]
        })

    # Start from the savings the user can actually afford (the same amount the model used), and
    # never suggest saving more than the income left after the suggested spending.
    current_savings = profile.get("Affordable_Savings", profile["Desired_Savings"])
    suggested_savings = min(
        profile["Desired_Savings"] + total_redirected,
        max(income - total_suggested_expenses, 0)
    )

    return {
        "categories": categories,
        "savings": {
            "current_amount": current_savings,
            "suggested_amount": suggested_savings,
            "current_rate": profile["Savings_Rate"],
            "suggested_rate": suggested_savings / income,
            "total_redirected": total_redirected
        },
        "projected": {
            "expense_ratio": total_suggested_expenses / income,
            "essential_spending_ratio": total_suggested_essential / income
        }
    }


# ==========================================================
# Attach Savings Goal Context to Spending Categories
# ==========================================================
# Cross-references each spending category against the user's savings goals by linked_category
# (e.g. a "Japan Trip" goal linked to the "Travel" category), so Recommendations can mention the
# goal instead of just flagging the spending in isolation.

def attach_savings_goals(categories, savings_goals):

    goals_by_category = {
        goal["linked_category"]: goal
        for goal in (savings_goals or [])
        if goal.get("linked_category")
    }

    for item in categories:

        goal = goals_by_category.get(item["category"])

        # The Miscellaneous row is made of the user's custom categories, so a goal linked to one
        # of them (e.g. Travel) is shown on it.
        for part in item.get("breakdown") or []:
            goal = goal or goals_by_category.get(part["category"])

        item["linked_goal"] = {
            "goal_id": goal["goal_id"],
            "name": goal["name"],
            "icon": goal["icon"],
            "target_amount": goal["target_amount"],
            "saved_amount": goal["saved_amount"],
            "remaining_amount": max(goal["target_amount"] - goal["saved_amount"], 0)
        } if goal else None

    return categories


# ==========================================================
# Describe the SHAP explanation in plain English
# ==========================================================
# Savings_Rate is the savings the user can afford (the planned savings, capped at what is left
# after spending) divided by income.

FEATURE_DISPLAY_NAMES = {
    "Savings_Rate": "Savings Rate",
    "Expense_Ratio_All": "Total Spending (share of income)",
    "Essential_Spending_Ratio_All": "Spending on Needs (share of income)"
}


def _feature_display_name(feature):
    return FEATURE_DISPLAY_NAMES.get(feature, feature.replace("_", " "))


# The single feature with the largest |SHAP value| - i.e. the one feature the model leaned on most
# for this prediction.

def get_top_shap_feature(shap_explanation):

    if not shap_explanation:
        return None

    return max(
        shap_explanation.items(),
        key=lambda item: abs(item[1])
    )[0]


def describe_shap_explanation(shap_explanation, spending_behaviour):

    if not shap_explanation:
        return ""

    top_feature = _feature_display_name(get_top_shap_feature(shap_explanation))

    return (
        f"{top_feature} had the strongest SHAP contribution to the "
        f"{spending_behaviour} classification and is therefore prioritised "
        f"in the recommendations below. Category-level recommendations are "
        f"additionally based on how your spending compares to the typical "
        f"range of users in the dataset for each category."
    )
