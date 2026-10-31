# ==========================================================
# report.py
# Financial Report (PDF) - Financial History -> Export Report
# ==========================================================
# A human-readable PDF, as opposed to Settings -> Data & Privacy's
# raw CSV export: scoped to a recent period (matching Financial
# History's "Last N Months" selector) rather than the user's whole
# history, and laid out to read top-to-bottom the same way the app's
# own pipeline works - Transactions, then the AI analysis built from
# them, then the recommendations that analysis produced.

import base64
import io
import traceback
from datetime import date

from flask import Blueprint, request, jsonify, send_file
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.units import mm
from reportlab.platypus import (
    SimpleDocTemplate, Table, TableStyle, Paragraph, Spacer, Image
)

from database import get_connection, get_user_by_id, get_assessment_detail
from preprocessing import compute_financial_profile
from history import _build_compare_period, _build_assessment_payload


report_bp = Blueprint("report", __name__)

VALID_GROUPS = (
    "financial_summary", "spending_by_category", "ai_spending_analysis",
    "shap_explanation", "recommendations", "transaction_details"
)

# Same slate blue as the app
ACCENT = colors.HexColor("#4A6580")
TEXT_HEAD = colors.HexColor("#384959")
TEXT_BODY = colors.HexColor("#374151")
TEXT_MUTED = colors.HexColor("#6B7280")
ROW_ALT = colors.HexColor("#F9FAFB")
BORDER = colors.HexColor("#E5E7EB")

styles = getSampleStyleSheet()

STYLE_BRAND = ParagraphStyle(
    "Brand", parent=styles["Normal"], fontName="Helvetica-Bold",
    fontSize=18, leading=22, textColor=ACCENT, spaceAfter=2
)
STYLE_SUBTITLE = ParagraphStyle(
    "Subtitle", parent=styles["Normal"], fontName="Helvetica",
    fontSize=10, leading=13, textColor=TEXT_MUTED, spaceAfter=10
)
STYLE_META = ParagraphStyle(
    "Meta", parent=styles["Normal"], fontName="Helvetica",
    fontSize=9, textColor=TEXT_BODY, leading=14
)
STYLE_SECTION = ParagraphStyle(
    "Section", parent=styles["Normal"], fontName="Helvetica-Bold",
    fontSize=13, leading=17, textColor=TEXT_HEAD, spaceBefore=18, spaceAfter=8
)
STYLE_STAT_LABEL = ParagraphStyle(
    "StatLabel", parent=styles["Normal"], fontName="Helvetica",
    fontSize=9, leading=20, textColor=TEXT_MUTED
)
STYLE_STAT_VALUE = ParagraphStyle(
    "StatValue", parent=styles["Normal"], fontName="Helvetica-Bold",
    fontSize=14, leading=18, textColor=TEXT_HEAD, spaceAfter=10
)
STYLE_BODY = ParagraphStyle(
    "Body", parent=styles["Normal"], fontName="Helvetica",
    fontSize=9.5, textColor=TEXT_BODY, leading=14
)
STYLE_MONTH_HEADING = ParagraphStyle(
    "MonthHeading", parent=styles["Normal"], fontName="Helvetica-Bold",
    fontSize=10.5, leading=14, textColor=TEXT_HEAD, spaceBefore=10, spaceAfter=4
)
STYLE_REC_TITLE = ParagraphStyle(
    "RecTitle", parent=styles["Normal"], fontName="Helvetica-Bold",
    fontSize=9.5, leading=13, textColor=ACCENT, spaceBefore=6
)


def _month_range(months):
    """
    "YYYY-MM" strings for the last `months` calendar months, oldest
    first, ending with the current month - same windowing
    get_monthly_trends() uses for Financial History's charts, so the
    report covers the same period the page's "Last N Months" picker
    shows.
    """

    today = date.today()

    result = []
    year, month = today.year, today.month

    for _ in range(months):

        result.append(f"{year:04d}-{month:02d}")

        month -= 1

        if month == 0:
            month = 12
            year -= 1

    result.reverse()

    return result


def _custom_month_range(from_month, to_month):
    """
    "YYYY-MM" strings from `from_month` to `to_month` inclusive, oldest
    first - the "Custom" period option, as opposed to _month_range()'s
    fixed "last N months ending today" window. Capped at 24 months,
    same ceiling _month_range() effectively has via export_report()'s
    own months clamp, so a typo'd year can't generate a huge report.
    """

    year, month = (int(part) for part in from_month.split("-"))
    end_year, end_month = (int(part) for part in to_month.split("-"))

    result = []

    while (year, month) <= (end_year, end_month) and len(result) < 24:

        result.append(f"{year:04d}-{month:02d}")

        month += 1

        if month == 13:
            month = 1
            year += 1

    return result


def _table(data, col_widths, header_bg=ACCENT, align_right_from=None, align_right_cols=None):

    table = Table(data, colWidths=col_widths, repeatRows=1)

    style = [
        ("BACKGROUND", (0, 0), (-1, 0), header_bg),
        ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
        ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
        ("FONTSIZE", (0, 0), (-1, -1), 8.5),
        ("FONTNAME", (0, 1), (-1, -1), "Helvetica"),
        ("TEXTCOLOR", (0, 1), (-1, -1), TEXT_BODY),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, ROW_ALT]),
        ("LINEBELOW", (0, 0), (-1, 0), 0.75, header_bg),
        ("LINEBELOW", (0, 1), (-1, -1), 0.5, BORDER),
        ("TOPPADDING", (0, 0), (-1, -1), 5),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
        ("LEFTPADDING", (0, 0), (-1, -1), 6),
        ("RIGHTPADDING", (0, 0), (-1, -1), 6),
        ("VALIGN", (0, 0), (-1, -1), "TOP")
    ]

    if align_right_from is not None:
        style.append(("ALIGN", (align_right_from, 0), (-1, -1), "RIGHT"))

    for column in align_right_cols or []:
        style.append(("ALIGN", (column, 0), (column, -1), "RIGHT"))

    table.setStyle(TableStyle(style))

    return table


def _period_expenses(user_id, month_list):

    connection = get_connection()
    cursor = connection.cursor()

    placeholders = ",".join("?" for _ in month_list)

    cursor.execute(f"""
        SELECT expense_date, type, category, amount, description
        FROM expenses
        WHERE user_id = ? AND substr(expense_date, 1, 7) IN ({placeholders})
        ORDER BY expense_date ASC, expense_id ASC
    """, (user_id, *month_list))

    rows = [dict(row) for row in cursor.fetchall()]

    connection.close()

    return rows


def _financial_summary_elements(user_id, month_list):

    rows = _period_expenses(user_id, month_list)

    total_income = sum(row["amount"] for row in rows if row["type"] == "Income")
    total_expenses = sum(row["amount"] for row in rows if row["type"] == "Expense")

    elements = [Paragraph("Financial Summary", STYLE_SECTION)]

    stat_row = Table([[
        Paragraph(f"<para>Total Income<br/><b><font size=14 color='#1F2937'>RM{total_income:,.2f}</font></b></para>", STYLE_STAT_LABEL),
        Paragraph(f"<para>Total Expenses<br/><b><font size=14 color='#1F2937'>RM{total_expenses:,.2f}</font></b></para>", STYLE_STAT_LABEL),
        Paragraph(f"<para>Net Cash Flow<br/><b><font size=14 color='#1F2937'>RM{total_income - total_expenses:,.2f}</font></b></para>", STYLE_STAT_LABEL)
    ]], colWidths=[57 * mm, 57 * mm, 57 * mm])
    stat_row.setStyle(TableStyle([
        ("LEFTPADDING", (0, 0), (-1, -1), 0),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 12)
    ]))

    elements.append(stat_row)

    if not rows:
        elements.append(Paragraph("No transactions were recorded in this period.", STYLE_BODY))

    return elements


def _spending_by_category_elements(user_id, month_list):

    rows = _period_expenses(user_id, month_list)

    category_totals = {}

    for row in rows:

        if row["type"] != "Expense":
            continue

        category = (row["category"] or "").replace("_", " ")
        category_totals[category] = category_totals.get(category, 0) + row["amount"]

    elements = [Paragraph("Spending by Category", STYLE_SECTION)]

    if not category_totals:
        elements.append(Paragraph("No expenses were recorded in this period.", STYLE_BODY))
        return elements

    total = sum(category_totals.values())

    table_data = [["Category", "Amount (RM)", "% of Total"]]

    for category, amount in sorted(category_totals.items(), key=lambda item: item[1], reverse=True):
        table_data.append([
            category,
            f"{amount:,.2f}",
            f"{(amount / total) * 100:.1f}%"
        ])

    elements.append(_table(
        table_data,
        [85 * mm, 40 * mm, 46 * mm],
        align_right_from=1
    ))

    return elements


def _transaction_details_elements(user_id, month_list):

    rows = _period_expenses(user_id, month_list)

    elements = [Paragraph("Transaction Details", STYLE_SECTION)]

    if not rows:
        elements.append(Paragraph("No transactions were recorded in this period.", STYLE_BODY))
        return elements

    table_data = [["Date", "Type", "Category", "Amount (RM)", "Description"]]

    for row in rows:
        table_data.append([
            row["expense_date"],
            row["type"],
            (row["category"] or "").replace("_", " "),
            f"{row['amount']:,.2f}",
            (row["description"] or "")[:60]
        ])

    elements.append(_table(
        table_data,
        [22 * mm, 18 * mm, 30 * mm, 25 * mm, 76 * mm],
        align_right_cols=[3]
    ))

    return elements


def _analysis_rows(user_id, month_list):

    connection = get_connection()
    cursor = connection.cursor()

    placeholders = ",".join("?" for _ in month_list)

    cursor.execute(f"""
        SELECT
            p.prediction_id, p.created_at, p.spending_behaviour,
            p.Healthy_probability, p.Moderate_probability, p.Unhealthy_probability,
            f.month AS analysed_month, f.Income, f.Desired_Savings, f.Rent,
            f.Groceries, f.Transport, f.Utilities, f.Entertainment, f.Eating_Out,
            f.Miscellaneous, f.Healthcare, f.Education, f.Insurance, f.Loan_Repayment
        FROM predictions p
        JOIN financial_data f ON f.financial_id = p.financial_id
        WHERE p.user_id = ? AND f.month IN ({placeholders})
            AND p.prediction_id = (
                SELECT MAX(p2.prediction_id)
                FROM predictions p2
                JOIN financial_data f2 ON f2.financial_id = p2.financial_id
                WHERE p2.user_id = p.user_id AND f2.month = f.month
            )
        ORDER BY p.prediction_id ASC
    """, (user_id, *month_list))

    rows = [dict(row) for row in cursor.fetchall()]

    connection.close()

    return rows


# ==========================================================
# AI Spending Analysis (compact) - the latest analysis in the
# period on one short block: the result and its confidence, why
# (the SHAP values in plain words) and the top recommendations.
# ==========================================================

SHAP_LABELS = {
    "Savings_Rate": "Desired Savings Rate",
    "Expense_Ratio": "Expense Ratio",
    "Essential_Spending_Ratio": "Essential Spending Ratio"
}

STYLE_RESULT = ParagraphStyle(
    "Result", parent=styles["Normal"], fontName="Helvetica",
    fontSize=10.5, leading=15, textColor=TEXT_HEAD
)
STYLE_SUBHEADING = ParagraphStyle(
    "SubHeading", parent=styles["Normal"], fontName="Helvetica-Bold",
    fontSize=10, leading=14, textColor=TEXT_HEAD, spaceBefore=10, spaceAfter=3
)



def _month_label(month):

    try:
        return date(int(month[:4]), int(month[5:7]), 1).strftime("%B %Y")
    except (TypeError, ValueError):
        return month or "-"


def _shap_strength(value):

    size = abs(value)

    if size >= 0.3:
        return "a lot"

    if size >= 0.1:
        return "somewhat"

    return "slightly"



# ---- Shared by the period report and the single-analysis PDF ----

def _result_elements(payload):

    behaviour = payload["spending_behaviour"]
    probabilities = payload.get("probabilities") or {}

    result_box = Table([[Paragraph(
        f"Spending behaviour: <b>{behaviour}</b> &nbsp;·&nbsp; "
        f"Confidence <b>{(probabilities.get(behaviour) or 0) * 100:.2f}%</b><br/>"
        f"<font size=8.5 color='#5b7185'>"
        + " &nbsp;·&nbsp; ".join(f"{name} {value * 100:.2f}%" for name, value in probabilities.items())
        + "</font>",
        STYLE_RESULT
    )]], colWidths=[174 * mm])
    result_box.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, -1), colors.HexColor("#EEF3F8")),
        ("BOX", (0, 0), (-1, -1), 0.75, BORDER),
        ("LEFTPADDING", (0, 0), (-1, -1), 10),
        ("TOPPADDING", (0, 0), (-1, -1), 8),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 8)
    ]))

    return [result_box]


# ---- "Your Top Recommendations", the same cards as the AI Analysis
# page (RecommendationsBody.jsx): one card per flagged category plus a
# card for each model feature no flagged category covers, ranked (the
# top SHAP factor first, then the categories furthest above their
# usual range) and cut to the top 3.

CATEGORY_LABELS = {"Eating_Out": "Eating Out", "Loan_Repayment": "Loan Repayment"}

CATEGORY_TIPS = {
    "Entertainment": "Set a monthly limit for fun spending, cancel subscriptions you rarely use, and choose free activities sometimes.",
    "Eating_Out": "Eat at home more often and bring food from home instead of buying meals outside.",
    "Groceries": "Make a shopping list, compare prices and avoid buying things you don't need.",
    "Transport": "Walk, take public transport or share rides when you can, and plan trips to avoid extra travel.",
    "Utilities": "Switch off lights and devices when not in use, and check if there's a cheaper phone or internet plan.",
    "Rent": "Rent is usually fixed - when you can, compare cheaper options or share the cost.",
    "Healthcare": "Check if insurance, a family plan or a government clinic can cover some of these costs.",
    "Education": "Look for scholarships, discounts or lower-cost options.",
    "Insurance": "Compare plans and check that you're not paying twice for the same cover.",
    "Loan_Repayment": "Avoid borrowing more, and pay off the most expensive debt first.",
    "Miscellaneous": "Write down small purchases for a month to see where the money goes."
}

FEATURE_CARDS = {
    "Savings_Rate": {
        "title": "Maintain Your Savings Target", "label": "desired savings rate", "concern": "Low",
        "text": "Continue maintaining your current savings target. You may consider setting a specific goal to stay consistent.",
        "concern_title": "Increase Your Savings Target",
        "concern_text": "Try to raise your monthly savings target towards the typical range - even a small increase builds a stronger financial buffer."
    },
    "Expense_Ratio": {
        "title": "Monitor Your Expense Ratio", "label": "expense ratio", "concern": "High",
        "text": "Continue monitoring your discretionary spending to stay within a healthy range.",
        "concern_title": "Reduce Your Expense Ratio",
        "concern_text": "Your total spending is high for your income. Review your spending across categories to find where you can cut back."
    },
    "Essential_Spending_Ratio": {
        "title": "Keep Monitoring Essential Expenses", "label": "essential spending ratio", "concern": "High",
        "text": "Continue monitoring your essential expenses (e.g., rent, groceries, transport) and keep enough income available for your savings goals.",
        "concern_title": "Review Your Essential Expenses",
        "concern_text": "A large share of your income goes to essential costs. Review recurring commitments such as housing and utilities where practical."
    }
}

LEVEL_WORDING = {
    "Low": ("Below Your Usual Range", "below the typical range"),
    "High": ("Above Your Usual Range", "above the typical range"),
    "Typical": ("Within Your Usual Range", "within your usual range")
}

CARD_LIMIT = 3


def _rm(amount):
    return f"RM{amount:,.0f}"


def _pct(ratio):
    return f"{ratio * 100:.1f}%"


def _category_driver(item):
    if not item.get("has_reference_range"):
        return None
    return "Essential_Spending_Ratio" if item.get("is_essential") else "Expense_Ratio"


def _recommendation_cards(payload):

    features = payload.get("features") or {}
    income = features.get("Income") or 0
    levels = payload.get("feature_levels") or {}
    top_feature = payload.get("top_shap_feature")
    behaviour = payload["spending_behaviour"]
    categories = (payload.get("spending_plan") or {}).get("categories") or []
    flagged = [item for item in categories if item.get("status") in ("Reduce", "Review")]

    cards = []

    for item in flagged:

        label = CATEGORY_LABELS.get(item["category"], item["category"].replace("_", " "))
        has_range = item.get("has_reference_range")
        ref = item.get("reference_range") or {}
        usual_max = (ref.get("q75") or 0) * income
        more = max(item["amount"] - usual_max, 0)

        if has_range:
            why = (
                f"You spent {_rm(item['amount'])} ({_pct(item['percent_of_income'])} of your income) on {label} "
                f"this month. People with the same monthly money (income or allowance) as you usually spend "
                f"{_rm(ref['q25'] * income)} – {_rm(usual_max)} ({_pct(ref['q25'])} – {_pct(ref['q75'])}), "
                f"so you spend about <b>{_rm(more)} more</b> than usual."
            )
        else:
            why = (
                f"You spend {_rm(item['amount'])}/month on {label} ({_pct(item['percent_of_income'])} of your "
                f"income) - a large enough share to flag, though there's no usual range to compare this category against."
            )

        goal = item.get("linked_goal")

        if not has_range:
            what = (
                f"{label} spending is associated with your {goal['name']} goal. Review your remaining goal balance "
                f"({_rm(goal['remaining_amount'])} left to save) before changing this spending."
                if goal else
                "Review whether this is a one-time or recurring expense - there's no usual range to suggest a target amount from."
            )
        elif item.get("is_essential"):
            what = CATEGORY_TIPS.get(item["category"], "Look for cheaper options for this cost where practical.")
            if item["category"] != "Rent":
                what += (
                    f" This is a need, so the app won't tell you to cut it - but bringing it down to the usual "
                    f"{_rm(usual_max)} would free up {_rm(more)} a month."
                )
        else:
            what = CATEGORY_TIPS.get(item["category"], f"Consider setting a lower monthly budget for {label.lower()}.")
            what += " The suggested amount below is a first step (25% less), not a requirement."

        footer = None
        if item.get("status") == "Reduce":
            footer = (
                f"Suggested amount: <b>{_rm(item.get('suggested_amount') or 0)}/month</b> &nbsp;·&nbsp; "
                f"Potential amount redirected: <b>{_rm(item.get('redirected_amount') or 0)}/month</b>"
            )

        driver = _category_driver(item)

        cards.append({
            "title": f"Review {label} Spending",
            "badge": "Above Your Usual Range" if has_range else "Worth Reviewing",
            "flagged": True,
            "top": bool(driver) and driver == top_feature,
            "excess": (item["percent_of_income"] - ref.get("q75", 0)) if has_range else item["percent_of_income"],
            "why": why, "what": what, "footer": footer
        })

    covered = {_category_driver(item) for item in flagged}

    for feature, meta in FEATURE_CARDS.items():

        if feature in covered:
            continue

        level = levels.get(feature) or "Typical"
        concern = level == meta["concern"]
        badge, phrase = LEVEL_WORDING.get(level, LEVEL_WORDING["Typical"])
        is_top = feature == top_feature
        value = features.get(feature) or 0

        cards.append({
            "title": meta["concern_title"] if concern else meta["title"],
            "badge": badge,
            "flagged": concern,
            "top": is_top and concern,
            "excess": 0,
            "why": (
                f"Your {meta['label']} is {_pct(value)}, which is {phrase}"
                + (f" and was the strongest factor in your {behaviour} classification." if is_top else ".")
            ),
            "what": meta["concern_text"] if concern else meta["text"],
            "footer": None
        })

    cards.sort(key=lambda card: (0 if card["top"] else 1 if card["flagged"] else 2, -card["excess"]))

    return cards[:CARD_LIMIT]


STYLE_CARD_TITLE = ParagraphStyle(
    "CardTitle", parent=styles["Normal"], fontName="Helvetica-Bold",
    fontSize=10.5, leading=14, textColor=TEXT_HEAD
)
STYLE_CARD_LABEL = ParagraphStyle(
    "CardLabel", parent=styles["Normal"], fontName="Helvetica-Bold",
    fontSize=7.5, leading=11, textColor=TEXT_MUTED, spaceBefore=5
)


def _recommendation_card_elements(payload):

    elements = []

    for card in _recommendation_cards(payload):

        badge_colour = "#dc2626" if card["flagged"] else "#059669"
        body = [
            Paragraph(f"{card['title']} &nbsp;<font size=8 color='{badge_colour}'>{card['badge']}</font>", STYLE_CARD_TITLE),
            Paragraph("WHY THIS RECOMMENDATION?", STYLE_CARD_LABEL),
            Paragraph(card["why"], STYLE_BODY),
            Paragraph("RECOMMENDATION", STYLE_CARD_LABEL),
            Paragraph(card["what"], STYLE_BODY)
        ]
        if card["footer"]:
            body.append(Spacer(1, 4))
            body.append(Paragraph(card["footer"], STYLE_BODY))

        box = Table([[body]], colWidths=[174 * mm])
        box.setStyle(TableStyle([
            ("BOX", (0, 0), (-1, -1), 0.75, BORDER),
            ("LINEBEFORE", (0, 0), (0, -1), 3, colors.HexColor("#d97706" if card["flagged"] else "#4A6580")),
            ("LEFTPADDING", (0, 0), (-1, -1), 10),
            ("RIGHTPADDING", (0, 0), (-1, -1), 10),
            ("TOPPADDING", (0, 0), (-1, -1), 8),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 8)
        ]))
        elements.append(box)
        elements.append(Spacer(1, 6))

    return elements


def _why_and_what_elements(payload, heading_style):

    elements = []
    behaviour = payload["spending_behaviour"]
    shap_explanation = payload.get("shap_explanation") or {}
    plotted = payload.get("shap_feature_values") or {}

    if shap_explanation:

        elements.append(Paragraph("Why (SHAP Explanation)", heading_style))

        if payload.get("shap_waterfall_png"):
            image = Image(io.BytesIO(base64.b64decode(payload["shap_waterfall_png"])))
            ratio = image.imageHeight / image.imageWidth
            image.drawWidth = 150 * mm
            image.drawHeight = 150 * mm * ratio
            elements.append(image)
            elements.append(Spacer(1, 6))

        for feature, value in sorted(shap_explanation.items(), key=lambda item: abs(item[1]), reverse=True):
            ratio_value = plotted.get(feature)
            ratio_text = f" ({ratio_value:.2f}%)" if ratio_value is not None else ""
            direction = "raised" if value >= 0 else "lowered"
            elements.append(Paragraph(
                f"&bull;&nbsp; {SHAP_LABELS.get(feature, feature)}{ratio_text} {direction} the chance of "
                f"being {behaviour} {_shap_strength(value)} ({value:+.2f})",
                STYLE_BODY
            ))

    elements.append(Paragraph("Your Top Recommendations", heading_style))
    elements.extend(_recommendation_card_elements(payload))

    return elements


# The AI part of the period report: a full section for each month in
# the period - the latest analysis of that month, the same one the app
# marks "Latest" - with its result, SHAP plot and plain words, and its
# recommendations.
def _ai_summary_elements(user_id, month_list):

    rows = _analysis_rows(user_id, month_list)

    elements = [Paragraph("AI Spending Analysis", STYLE_SECTION)]

    if not rows:
        elements.append(Paragraph("No spending analysis was run in this period.", STYLE_BODY))
        return elements

    for row in rows:

        detail = get_assessment_detail(user_id, row["prediction_id"])

        if not detail:
            continue

        payload = _build_assessment_payload(user_id, detail)
        run_on = (row["created_at"] or "")[:16].replace("T", " ")

        elements.append(Paragraph(
            f"{_month_label(row['analysed_month'])} &nbsp;<font size=8.5 color='#5b7185'>(latest analysis, run on {run_on})</font>",
            STYLE_MONTH_HEADING
        ))
        elements.extend(_result_elements(payload))
        elements.extend(_why_and_what_elements(payload, STYLE_SUBHEADING))
        elements.append(Spacer(1, 8))

    return elements

# ==========================================================
# Comparison Report (PDF) - Financial History -> Compare Periods
# ==========================================================
# The one export path that isn't scoped by "Last N Months" - it takes
# the exact two periods the user is already looking at on the Compare
# Periods card, so the PDF matches what's on screen rather than a
# separately-chosen range.

def _comparison_row(label, value1, value2, fmt, higher_is_better=None):

    delta = value2 - value1

    if abs(delta) < 1e-9:
        change = "No change"

    else:

        arrow = "+" if delta > 0 else "-"

        if higher_is_better is None:
            change = f"{arrow}{fmt(abs(delta))}"
        else:
            good = (delta > 0) == higher_is_better
            change = f"{'↑' if delta > 0 else '↓'} {fmt(abs(delta))} ({'better' if good else 'worse'})"

    return [label, fmt(value1), fmt(value2), change]


BEHAVIOUR_RANK = {"Healthy": 0, "Moderate": 1, "Unhealthy": 2}


def _comparison_elements(period1, period2):

    elements = []

    if not period1["found"] or not period2["found"]:

        missing = [_month_label(p["month"]) for p in (period1, period2) if not p["found"]]

        elements.append(Paragraph("Comparison", STYLE_SECTION))
        elements.append(Paragraph(
            f"No AI spending analysis was found for {' and '.join(missing)} - "
            "run one from AI Analysis first, then export this comparison again.",
            STYLE_BODY
        ))

        return elements

    label1 = _month_label(period1["month"])
    label2 = _month_label(period2["month"])
    money = lambda v: f"RM{v:,.0f}"
    pct = lambda v: f"{v * 100:.1f}%"

    # ---- The answer, the same sentence as the Compare Months card ----
    rank1 = BEHAVIOUR_RANK.get(period1["spending_behaviour"], 1)
    rank2 = BEHAVIOUR_RANK.get(period2["spending_behaviour"], 1)

    if rank2 < rank1:
        behaviour_line = f"Your spending behaviour improved from <b>{period1['spending_behaviour']}</b> to <b>{period2['spending_behaviour']}</b>."
    elif rank2 > rank1:
        behaviour_line = f"Your spending behaviour went from <b>{period1['spending_behaviour']}</b> to <b>{period2['spending_behaviour']}</b>."
    else:
        behaviour_line = f"Your spending behaviour stayed <b>{period2['spending_behaviour']}</b>."

    saved_more = period2["saving"] - period1["saving"]
    wants_less = period1["wants"] - period2["wants"]

    saving_part = (
        f"You saved <b>{money(saved_more)} more</b>" if saved_more > 0.5 else
        f"You saved <b>{money(-saved_more)} less</b>" if saved_more < -0.5 else
        "Your savings stayed the same"
    )
    wants_part = (
        f"spent <b>{money(wants_less)} less</b> on wants" if wants_less > 0.5 else
        f"spent <b>{money(-wants_less)} more</b> on wants" if wants_less < -0.5 else
        "spent the same on wants"
    )

    answer = Table([[Paragraph(
        f"{behaviour_line}<br/>{saving_part} and {wants_part} than in {label1}.", STYLE_RESULT
    )]], colWidths=[174 * mm])
    answer.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, -1), colors.HexColor("#EEF3F8")),
        ("BOX", (0, 0), (-1, -1), 0.75, BORDER),
        ("LEFTPADDING", (0, 0), (-1, -1), 10),
        ("TOPPADDING", (0, 0), (-1, -1), 8),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 8)
    ]))

    elements.append(Paragraph(f"{label1} vs {label2}", STYLE_SECTION))
    elements.append(answer)

    # ---- Where your money went ----
    def parts(period):
        left = max(period["income"] - period["needs"] - period["wants"] - period["other"] - period["saving"], 0)
        return {"Needs": period["needs"], "Wants": period["wants"], "Other": period["other"],
                "Saving": period["saving"], "Left over": left}

    parts1, parts2 = parts(period1), parts(period2)

    elements.append(Paragraph("Where Your Money Went", STYLE_SECTION))

    table_data = [["", label1, label2, "Change"]]
    table_data.append(_comparison_row("Money in", period1["income"], period2["income"], money, higher_is_better=True))
    better = {"Needs": False, "Wants": False, "Other": None, "Saving": True, "Left over": True}
    for name in parts1:
        row = _comparison_row(name, parts1[name], parts2[name], money, higher_is_better=better[name])
        if period1["income"] > 0 and period2["income"] > 0:
            row[1] += f" ({pct(parts1[name] / period1['income'])})"
            row[2] += f" ({pct(parts2[name] / period2['income'])})"
        table_data.append(row)
    table_data.append(_comparison_row(
        "Unnecessary spending", period1["unnecessary_spending"], period2["unnecessary_spending"], money, higher_is_better=False
    ))

    elements.append(_table(table_data, [42 * mm, 42 * mm, 42 * mm, 48 * mm], align_right_from=1))

    # ---- The model's ratios and result ----
    elements.append(Paragraph("AI Analysis", STYLE_SECTION))

    ratio_rows = [
        ["", label1, label2, "Change"],
        _comparison_row("Desired Savings Rate", period1["savings_rate"], period2["savings_rate"], pct, higher_is_better=True),
        _comparison_row("Expense Ratio", period1["expense_ratio"], period2["expense_ratio"], pct, higher_is_better=False),
        _comparison_row("Essential Spending Ratio", period1["essential_spending_ratio"], period2["essential_spending_ratio"], pct, higher_is_better=False),
        ["Spending Behaviour", period1["spending_behaviour"], period2["spending_behaviour"],
         "Same" if rank1 == rank2 else ("Better" if rank2 < rank1 else "Worse")]
    ]

    elements.append(_table(ratio_rows, [42 * mm, 42 * mm, 42 * mm, 48 * mm], align_right_from=1))

    elements.append(Paragraph(
        "Unnecessary spending = spending on wants (eating out and entertainment) above what's "
        "normal for people with the same monthly money. Based on the latest AI analysis of each month.",
        ParagraphStyle("Note", parent=STYLE_BODY, fontSize=8, textColor=TEXT_MUTED, spaceBefore=8)
    ))

    return elements


def _build_comparison_pdf(user, month1, month2):

    buffer = io.BytesIO()

    doc = SimpleDocTemplate(
        buffer, pagesize=A4,
        topMargin=18 * mm, bottomMargin=18 * mm,
        leftMargin=18 * mm, rightMargin=18 * mm
    )

    period1 = _build_compare_period(user["user_id"], month1)
    period2 = _build_compare_period(user["user_id"], month2)

    story = [
        Paragraph("FINLYTICS", STYLE_BRAND),
        Paragraph("Personal Finance Management - Financial Comparison Report", STYLE_SUBTITLE)
    ]

    meta_table = Table([[
        Paragraph(f"<b>Report For:</b> {user['name']}<br/>{user['email']}", STYLE_META),
        Paragraph(f"<b>Comparing:</b> {_month_label(month1)} vs {_month_label(month2)}<br/><b>Currency:</b> MYR", STYLE_META),
        Paragraph(f"<b>Generated:</b> {date.today().strftime('%d %B %Y')}", STYLE_META)
    ]], colWidths=[65 * mm, 55 * mm, 51 * mm])
    meta_table.setStyle(TableStyle([
        ("LEFTPADDING", (0, 0), (-1, -1), 0),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("LINEBELOW", (0, 0), (-1, -1), 0.75, BORDER),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 10)
    ]))

    story.append(meta_table)

    story.extend(_comparison_elements(period1, period2))

    def _footer(canvas, doc_):

        canvas.saveState()

        canvas.setFont("Helvetica", 7.5)
        canvas.setFillColor(TEXT_MUTED)

        canvas.drawString(
            18 * mm, 12 * mm,
            "Generated by Finlytics - this report is generated based on the "
            "financial information recorded in the system."
        )

        canvas.drawRightString(
            A4[0] - 18 * mm, 12 * mm, f"Page {doc_.page}"
        )

        canvas.restoreState()

    doc.build(story, onFirstPage=_footer, onLaterPages=_footer)

    buffer.seek(0)

    return buffer


@report_bp.route("/export/comparison", methods=["GET"])
def export_comparison():

    user_id = request.args.get("user_id", type=int)

    if not user_id:
        return jsonify({"error": "user_id is required."}), 400

    user = get_user_by_id(user_id)

    if not user:
        return jsonify({"error": "User not found."}), 404

    month1 = request.args.get("month1")
    month2 = request.args.get("month2")

    if not month1 or not month2:
        return jsonify({"error": "month1 and month2 are required."}), 400

    try:

        buffer = _build_comparison_pdf(user, month1, month2)

        return send_file(
            buffer,
            mimetype="application/pdf",
            as_attachment=True,
            download_name=f"Finlytics_Comparison_{month1}_vs_{month2}.pdf"
        )

    except Exception as error:

        traceback.print_exc()

        return jsonify({"error": f"Comparison report generation failed: {error}"}), 500


def _build_pdf(user, groups, month_list):

    buffer = io.BytesIO()

    doc = SimpleDocTemplate(
        buffer, pagesize=A4,
        topMargin=18 * mm, bottomMargin=18 * mm,
        leftMargin=18 * mm, rightMargin=18 * mm
    )

    period_label = f"{month_list[0]} to {month_list[-1]}" if month_list else "-"

    story = [
        Paragraph("FINLYTICS", STYLE_BRAND),
        Paragraph("Personal Finance Management - Financial Report", STYLE_SUBTITLE)
    ]

    meta_table = Table([[
        Paragraph(f"<b>Report For:</b> {user['name']}<br/>{user['email']}", STYLE_META),
        Paragraph(f"<b>Period:</b> {period_label}<br/><b>Currency:</b> MYR", STYLE_META),
        Paragraph(f"<b>Generated:</b> {date.today().strftime('%d %B %Y')}", STYLE_META)
    ]], colWidths=[65 * mm, 55 * mm, 51 * mm])
    meta_table.setStyle(TableStyle([
        ("LEFTPADDING", (0, 0), (-1, -1), 0),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("LINEBELOW", (0, 0), (-1, -1), 0.75, BORDER),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 10)
    ]))

    story.append(meta_table)

    # Rendered in the same order the section checkboxes are presented
    # in the Export Report modal.
    if "financial_summary" in groups:
        story.extend(_financial_summary_elements(user["user_id"], month_list))

    if "spending_by_category" in groups:
        story.extend(_spending_by_category_elements(user["user_id"], month_list))

    # One compact block: result, why (SHAP) and top recommendations.
    # "shap_explanation" / "recommendations" are still accepted from
    # older requests, but are part of this same block.
    if any(group in groups for group in ("ai_spending_analysis", "shap_explanation", "recommendations")):
        story.extend(_ai_summary_elements(user["user_id"], month_list))

    if "transaction_details" in groups:
        story.extend(_transaction_details_elements(user["user_id"], month_list))

    def _footer(canvas, doc_):

        canvas.saveState()

        canvas.setFont("Helvetica", 7.5)
        canvas.setFillColor(TEXT_MUTED)

        canvas.drawString(
            18 * mm, 12 * mm,
            "Generated by Finlytics - this report is generated based on the "
            "financial information recorded in the system."
        )

        canvas.drawRightString(
            A4[0] - 18 * mm, 12 * mm, f"Page {doc_.page}"
        )

        canvas.restoreState()

    doc.build(story, onFirstPage=_footer, onLaterPages=_footer)

    buffer.seek(0)

    return buffer


@report_bp.route("/export/report", methods=["GET"])
def export_report():

    user_id = request.args.get("user_id", type=int)

    if not user_id:
        return jsonify({"error": "user_id is required."}), 400

    user = get_user_by_id(user_id)

    if not user:
        return jsonify({"error": "User not found."}), 404

    groups = [group for group in request.args.get("groups", "").split(",") if group]

    invalid_groups = [group for group in groups if group not in VALID_GROUPS]

    if invalid_groups:
        return jsonify({"error": f"Unknown report section(s): {', '.join(invalid_groups)}"}), 400

    if not groups:
        return jsonify({"error": "Select at least one section to include in the report."}), 400

    # Two mutually exclusive ways to scope the period: a fixed "last N
    # months ending today" window (This Month/Last 3/Last 6), or an
    # explicit from/to range (Custom). from_month/to_month, when both
    # given, take priority over months.
    from_month = request.args.get("from_month")
    to_month = request.args.get("to_month")

    if from_month and to_month:

        if from_month > to_month:
            return jsonify({"error": "'From' month must not be after 'To' month."}), 400

        try:
            month_list = _custom_month_range(from_month, to_month)
        except ValueError:
            return jsonify({"error": "from_month and to_month must be in YYYY-MM format."}), 400

    else:

        months = request.args.get("months", default=6, type=int)
        months = max(1, min(months, 24))

        month_list = _month_range(months)

    try:

        buffer = _build_pdf(user, groups, month_list)

        return send_file(
            buffer,
            mimetype="application/pdf",
            as_attachment=True,
            download_name=f"Finlytics_Report_{date.today().isoformat()}.pdf"
        )

    except Exception as error:

        traceback.print_exc()

        return jsonify({"error": f"Report generation failed: {error}"}), 500


# ==========================================================
# Prediction Report (PDF) - one saved prediction, monthly or
# Quick Analysis: the amounts it used, the result, why (SHAP plot
# and plain words) and the top recommendations.
# ==========================================================

def _pdf_footer(canvas, doc_):

    canvas.saveState()
    canvas.setFont("Helvetica", 7.5)
    canvas.setFillColor(TEXT_MUTED)
    canvas.drawString(
        18 * mm, 12 * mm,
        "Generated by Finlytics - this report is generated based on the "
        "financial information recorded in the system."
    )
    canvas.drawRightString(A4[0] - 18 * mm, 12 * mm, f"Page {doc_.page}")
    canvas.restoreState()


def _build_prediction_pdf(user, payload):

    buffer = io.BytesIO()

    doc = SimpleDocTemplate(
        buffer, pagesize=A4,
        topMargin=18 * mm, bottomMargin=18 * mm,
        leftMargin=18 * mm, rightMargin=18 * mm
    )

    month = payload.get("analysed_month")
    analysis_type = f"Monthly - {_month_label(month)}" if month else "Quick Analysis"
    created_at = (payload.get("created_at") or "")[:16].replace("T", " ")

    story = [
        Paragraph("FINLYTICS", STYLE_BRAND),
        Paragraph("Personal Finance Management - Spending Analysis Report", STYLE_SUBTITLE)
    ]

    meta_table = Table([[
        Paragraph(f"<b>Report For:</b> {user['name']}<br/>{user['email']}", STYLE_META),
        Paragraph(f"<b>Analysis:</b> {analysis_type}<br/><b>Currency:</b> MYR", STYLE_META),
        Paragraph(f"<b>Run On:</b> {created_at}<br/><b>Generated:</b> {date.today().strftime('%d %B %Y')}", STYLE_META)
    ]], colWidths=[62 * mm, 58 * mm, 54 * mm])
    meta_table.setStyle(TableStyle([
        ("LEFTPADDING", (0, 0), (-1, -1), 0),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("LINEBELOW", (0, 0), (-1, -1), 0.75, BORDER),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 10)
    ]))
    story.append(meta_table)

    story.append(Paragraph("Result", STYLE_SECTION))
    story.extend(_result_elements(payload))

    # ---- Amounts used ----
    features = payload.get("features") or {}
    categories = (payload.get("spending_plan") or {}).get("categories") or []

    story.append(Paragraph("Amounts Used", STYLE_SECTION))

    amount_rows = [("Income", features.get("Income") or 0), ("Desired Savings", features.get("Desired_Savings") or 0)]
    amount_rows += [
        (item["category"].replace("_", " "), item["amount"])
        for item in categories if (item.get("amount") or 0) > 0
    ]

    # Two label/amount pairs per row so the list stays short
    half = (len(amount_rows) + 1) // 2
    table_data = [["Item", "Amount (RM)", "Item", "Amount (RM)"]]
    for i in range(half):
        left = amount_rows[i]
        right = amount_rows[i + half] if i + half < len(amount_rows) else ("", None)
        table_data.append([
            left[0], f"{left[1]:,.2f}",
            right[0], f"{right[1]:,.2f}" if right[1] is not None else ""
        ])

    story.append(_table(
        table_data, [52 * mm, 35 * mm, 52 * mm, 35 * mm], align_right_cols=[1, 3]
    ))

    story.extend(_why_and_what_elements(payload, STYLE_SECTION))

    doc.build(story, onFirstPage=_pdf_footer, onLaterPages=_pdf_footer)

    buffer.seek(0)

    return buffer


@report_bp.route("/export/prediction", methods=["GET"])
def export_prediction():

    user_id = request.args.get("user_id", type=int)
    prediction_id = request.args.get("prediction_id", type=int)

    if not user_id or not prediction_id:
        return jsonify({"error": "user_id and prediction_id are required."}), 400

    user = get_user_by_id(user_id)

    if not user:
        return jsonify({"error": "User not found."}), 404

    # get_assessment_detail only returns the prediction if it belongs
    # to this user
    detail = get_assessment_detail(user_id, prediction_id)

    if not detail:
        return jsonify({"error": "No matching record was found."}), 404

    try:

        payload = _build_assessment_payload(user_id, detail)
        buffer = _build_prediction_pdf(user, payload)
        label = payload.get("analysed_month") or "Quick_Analysis"

        return send_file(
            buffer,
            mimetype="application/pdf",
            as_attachment=True,
            download_name=f"Finlytics_Analysis_{label}_{prediction_id}.pdf"
        )

    except Exception as error:

        traceback.print_exc()

        return jsonify({"error": f"Analysis report generation failed: {error}"}), 500
