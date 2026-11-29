# ==========================================================
# report.py
# Financial Report (PDF) - Financial History -> Export Report
# ==========================================================
# A human-readable PDF, as opposed to Settings -> Data & Privacy's raw CSV export: scoped to a
# recent period (matching Financial History's "Last N Months" selector) rather than the user's
# whole history, and laid out to read top-to-bottom the same way the app's own pipeline works -
# Transactions, then the AI analysis built from them, then the recommendations that analysis
# produced.

import base64
import io
import traceback
from datetime import date, datetime

from flask import Blueprint, request, jsonify, send_file
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.units import mm
from reportlab.platypus import (
    SimpleDocTemplate, Table, TableStyle, Paragraph, Spacer, Image, KeepTogether, HRFlowable
)
from reportlab.graphics.shapes import Drawing, Rect, Line

from database import (
    get_connection, get_user_by_id, get_assessment_detail,
    get_budgets, list_expenses, split_expense_by_funding_source
)
from preprocessing import compute_financial_profile
from history import _build_assessment_payload


report_bp = Blueprint("report", __name__)

VALID_GROUPS = (
    "financial_summary", "spending_by_category", "budget_vs_actual", "ai_spending_analysis",
    "shap_explanation", "recommendations", "transaction_details"
)

# The two reports the Export pop-up offers, and the sections in each
REPORT_TYPES = {
    "spending": {
        "title": "Spending & Budget Report",
        "groups": ["financial_summary", "spending_by_category", "budget_vs_actual"]
    },
    "analysis": {
        "title": "Spending Analysis Report",
        "groups": ["ai_spending_analysis"]
    }
}

# Same slate blue as the app
ACCENT = colors.HexColor("#4A6580")
TEXT_HEAD = colors.HexColor("#384959")
TEXT_BODY = colors.HexColor("#374151")
TEXT_MUTED = colors.HexColor("#6B7280")
ROW_ALT = colors.HexColor("#F9FAFB")
HEADER_BG = colors.HexColor("#EEF3F8")
BORDER = colors.HexColor("#E5E7EB")

styles = getSampleStyleSheet()

STYLE_META = ParagraphStyle(
    "Meta", parent=styles["Normal"], fontName="Helvetica",
    fontSize=9, textColor=TEXT_BODY, leading=14
)
STYLE_SECTION = ParagraphStyle(
    "Section", parent=styles["Normal"], fontName="Helvetica-Bold",
    fontSize=13, leading=17, textColor=TEXT_HEAD, spaceBefore=22, spaceAfter=8,
    keepWithNext=1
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
    fontSize=10.5, leading=14, textColor=TEXT_HEAD, spaceBefore=10, spaceAfter=4,
    keepWithNext=1
)
STYLE_REC_TITLE = ParagraphStyle(
    "RecTitle", parent=styles["Normal"], fontName="Helvetica-Bold",
    fontSize=9.5, leading=13, textColor=ACCENT, spaceBefore=6
)


def _month_range(months):
    """"YYYY-MM" strings for the last `months` calendar months, oldest first, ending with the current month."""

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
    """"YYYY-MM" strings from `from_month` to `to_month` inclusive, oldest first."""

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
        ("BACKGROUND", (0, 0), (-1, 0), HEADER_BG),
        ("TEXTCOLOR", (0, 0), (-1, 0), TEXT_HEAD),
        ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
        ("FONTSIZE", (0, 0), (-1, -1), 8.5),
        ("FONTNAME", (0, 1), (-1, -1), "Helvetica"),
        ("TEXTCOLOR", (0, 1), (-1, -1), TEXT_BODY),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, ROW_ALT]),
        ("LINEABOVE", (0, 0), (-1, 0), 0.75, header_bg),
        ("LINEBELOW", (0, 0), (-1, 0), 0.75, header_bg),
        ("LINEBELOW", (0, 1), (-1, -1), 0.5, BORDER),
        ("TOPPADDING", (0, 0), (-1, -1), 5),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
        ("LEFTPADDING", (0, 0), (-1, -1), 7),
        ("RIGHTPADDING", (0, 0), (-1, -1), 7),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE")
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
    elements = [_heading("Financial Summary", STYLE_SECTION)]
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

    elements = [_heading("Spending by Category", STYLE_SECTION)]

    # Say which months the totals cover, as they add up the whole period
    if len(month_list) > 1:
        covers = f"{_month_label(month_list[0])} to {_month_label(month_list[-1])}"
        elements.append(Paragraph(
            f"Total spending in each category from {covers}, with all months added together.",
            STYLE_INTRO
        ))
    elif month_list:
        elements.append(Paragraph(f"Total spending in each category in {_month_label(month_list[0])}.", STYLE_INTRO))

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


def _budget_elements(user_id, month_list):
    elements = [_heading("Budget vs Actual", STYLE_SECTION)]
    any_budget = False
    months_without_budget = []

    for month in month_list:
        budget_amounts = {
            category: amount for category, amount in get_budgets(user_id, month).items() if amount > 0
        }

        if not budget_amounts:
            months_without_budget.append(month)
            continue

        any_budget = True
        spent = {}
        for expense in list_expenses(user_id, month=month):
            income_funded, _ = split_expense_by_funding_source(expense)
            spent[expense["category"]] = spent.get(expense["category"], 0) + income_funded

        if len(month_list) > 1:
            elements.append(Paragraph(_month_label(month), STYLE_MONTH_HEADING))

        table_data = [["Category", "Budget (RM)", "Spent (RM)", "Status"]]
        over_rows = []

        for row_index, category in enumerate(sorted(budget_amounts), start=1):
            budget = budget_amounts[category]
            actual = spent.get(category, 0)

            if actual > budget:
                status = f"Over by RM{actual - budget:,.2f}"
                over_rows.append(row_index)
            elif actual >= budget * 0.8:
                status = f"{actual / budget * 100:.1f}% used"
            else:
                status = "Within budget"

            table_data.append([category.replace("_", " "), f"{budget:,.2f}", f"{actual:,.2f}", status])

        total_budget = sum(budget_amounts.values())
        total_spent = sum(spent.get(category, 0) for category in budget_amounts)
        table_data.append(["Total", f"{total_budget:,.2f}", f"{total_spent:,.2f}",
                           f"{total_spent / total_budget * 100:.1f}% used" if total_budget else ""])

        table = _table(table_data, [62 * mm, 36 * mm, 36 * mm, 40 * mm], align_right_cols=[1, 2])
        extra = [("FONTNAME", (0, -1), (-1, -1), "Helvetica-Bold")]
        extra += [("TEXTCOLOR", (3, row), (3, row), colors.HexColor("#dc2626")) for row in over_rows]
        table.setStyle(TableStyle(extra))
        elements.append(table)

    if not any_budget:
        elements.append(Paragraph("No budgets were set for this period.", STYLE_BODY))
    elif months_without_budget:
        # Months with no budget are left out above, so say which ones
        names = [_month_label(month) for month in months_without_budget]
        listed = names[0] if len(names) == 1 else ", ".join(names[:-1]) + " and " + names[-1]
        elements.append(Spacer(1, 4))
        elements.append(Paragraph(
            f"No budget was set for {listed}, so {'it is' if len(names) == 1 else 'they are'} not shown.",
            STYLE_SMALL
        ))

    return elements


def _transaction_details_elements(user_id, month_list):
    rows = _period_expenses(user_id, month_list)
    elements = [_heading("Transaction Details", STYLE_SECTION)]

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
# ==========================================================
# period on one short block: the result and its confidence, why (the SHAP values in plain words)
# and the top recommendations.

SHAP_LABELS = {
    "Savings_Rate": "Savings Rate",
    "Expense_Ratio": "Total Spending",
    "Essential_Spending_Ratio": "Spending on Needs"
}

STYLE_RESULT = ParagraphStyle(
    "Result", parent=styles["Normal"], fontName="Helvetica",
    fontSize=10.5, leading=15, textColor=TEXT_HEAD
)
STYLE_SUBHEADING = ParagraphStyle(
    "SubHeading", parent=styles["Normal"], fontName="Helvetica-Bold",
    fontSize=10, leading=14, textColor=TEXT_HEAD, spaceBefore=10, spaceAfter=3,
    keepWithNext=1
)

# A short description that sits between a heading and its table, so the heading, the description
# and the table stay on the same page.
STYLE_INTRO = ParagraphStyle("Intro", parent=STYLE_BODY, keepWithNext=1, spaceAfter=5)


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


# ---- Shared look: header band, section headings ----

STYLE_BAND_BRAND = ParagraphStyle(
    "BandBrand", parent=styles["Normal"], fontName="Helvetica-Bold",
    fontSize=18, leading=22, textColor=colors.white
)
STYLE_BAND_SUB = ParagraphStyle(
    "BandSub", parent=styles["Normal"], fontName="Helvetica",
    fontSize=9.5, leading=13, textColor=colors.HexColor("#D6E0EA")
)
STYLE_META_LABEL = ParagraphStyle(
    "MetaLabel", parent=styles["Normal"], fontName="Helvetica-Bold",
    fontSize=7, leading=10, textColor=TEXT_MUTED
)
STYLE_META_VALUE = ParagraphStyle(
    "MetaValue", parent=styles["Normal"], fontName="Helvetica",
    fontSize=9, leading=12, textColor=TEXT_HEAD
)


def _report_header(title, meta):
    """Slate band with the brand and report title, then a light row of meta details."""

    band = Table([[
        _logo(),
        [Paragraph("FINLYTICS", STYLE_BAND_BRAND), Paragraph(f"Personal Finance Management: {title}", STYLE_BAND_SUB)]
    ]], colWidths=[16 * mm, 158 * mm])
    band.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, -1), ACCENT),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("LEFTPADDING", (0, 0), (0, 0), 12),
        ("LEFTPADDING", (1, 0), (1, 0), 4),
        ("TOPPADDING", (0, 0), (-1, -1), 10),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 10)
    ]))

    # The first column (name and email) gets more room
    first = 62 * mm
    rest = (174 * mm - first) / (len(meta) - 1)
    details = Table([[
        [Paragraph(label.upper(), STYLE_META_LABEL), Paragraph(value, STYLE_META_VALUE)]
        for label, value in meta
    ]], colWidths=[first] + [rest] * (len(meta) - 1))
    details.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, -1), HEADER_BG),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("LEFTPADDING", (0, 0), (-1, -1), 12),
        ("TOPPADDING", (0, 0), (-1, -1), 7),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 8)
    ]))

    return [band, details, Spacer(1, 4)]


def _logo(size=30):
    """The Finlytics mark from the app (BrandMark.jsx): four rising bars, here in slate on a white rounded square so it shows on the band."""

    drawing = Drawing(size, size)
    drawing.add(Rect(0, 0, size, size, rx=6, ry=6, fillColor=colors.white, strokeColor=None))
    scale = size / 24 * 0.55
    offset = (size - 24 * scale) / 2
    # Same bars as the SVG path M4 18V13 M10 18V8 M16 18V11 M22 18V4 (y flipped, as the PDF's y
    # axis points up).
    for x, top in ((4, 13), (10, 8), (16, 11), (22, 4)):
        drawing.add(Line(
            offset + (x - 1) * scale, offset + (24 - 18) * scale,
            offset + (x - 1) * scale, offset + (24 - top) * scale,
            strokeColor=ACCENT, strokeWidth=2.6 * scale, strokeLineCap=1
        ))
    return drawing


def _heading(text, style):
    """A section heading with a short accent bar on its left."""

    heading = Table([[Paragraph(text, ParagraphStyle(
        "HeadingText", parent=style, spaceBefore=0, spaceAfter=0, keepWithNext=0
    ))]], colWidths=[174 * mm])
    heading.setStyle(TableStyle([
        ("LINEBEFORE", (0, 0), (0, -1), 3, ACCENT),
        ("LEFTPADDING", (0, 0), (-1, -1), 8),
        ("TOPPADDING", (0, 0), (-1, -1), 1),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 1)
    ]))
    heading.keepWithNext = 1
    heading.spaceAfter = style.spaceAfter

    if style is not STYLE_SECTION:
        heading.spaceBefore = style.spaceBefore
        return heading

    # Main sections: a thin full-width line with space around it, so it's clear one part has ended
    # and the next begins.
    divider = HRFlowable(width="100%", thickness=0.6, color=BORDER, spaceBefore=0, spaceAfter=14)
    section = Table([[[divider, heading]]], colWidths=[174 * mm])
    section.setStyle(TableStyle([
        ("LEFTPADDING", (0, 0), (-1, -1), 0),
        ("RIGHTPADDING", (0, 0), (-1, -1), 0),
        ("TOPPADDING", (0, 0), (-1, -1), 0),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 0)
    ]))
    section.keepWithNext = 1
    section.spaceBefore = style.spaceBefore
    section.spaceAfter = style.spaceAfter

    return section


def _bar(fraction, colour, width=60 * mm, height=6):
    """A small horizontal bar (filled share of a light track)."""

    drawing = Drawing(width, height)
    drawing.add(Rect(0, 0, width, height, fillColor=colors.HexColor("#E8EEF4"), strokeColor=None, rx=3, ry=3))
    if fraction > 0:
        drawing.add(Rect(0, 0, max(width * min(fraction, 1), height), height,
                         fillColor=colors.HexColor(colour), strokeColor=None, rx=3, ry=3))
    return drawing


def _swatch(colour, size=8):
    drawing = Drawing(size, size)
    drawing.add(Rect(0, 0, size, size, fillColor=colors.HexColor(colour), strokeColor=None, rx=2, ry=2))
    return drawing


BEHAVIOUR_COLOURS = {
    "Healthy": ("#059669", "#ECFDF5"),
    "Moderate": ("#d97706", "#FFFBEB"),
    "Unhealthy": ("#dc2626", "#FEF2F2")
}


BEHAVIOUR_DESCRIPTIONS = {
    "Healthy": "You are generally managing your spending well. Keep up your good financial habits!",
    "Moderate": "Your spending is reasonable, but there's room to tighten a few areas.",
    "Unhealthy": "Your spending pattern may need attention. See the recommendations below."
}


def _result_elements(payload):
    behaviour = payload["spending_behaviour"]
    probabilities = payload.get("probabilities") or {}
    colour, tint = BEHAVIOUR_COLOURS.get(behaviour, ("#4A6580", "#EEF3F8"))
    left = [
        Paragraph("YOUR SPENDING BEHAVIOUR", STYLE_META_LABEL),
        Paragraph(behaviour, ParagraphStyle(
            "Behaviour", parent=styles["Normal"], fontName="Helvetica-Bold",
            fontSize=22, leading=27, textColor=colors.HexColor(colour)
        )),
        Paragraph(f"Confidence <b>{(probabilities.get(behaviour) or 0) * 100:.2f}%</b>", STYLE_BODY),
        # Same one-line meaning as the app's result card
        Spacer(1, 3),
        Paragraph(BEHAVIOUR_DESCRIPTIONS.get(behaviour, ""), STYLE_BODY)
    ]

    bars = Table([
        [Paragraph(name, STYLE_BODY), _bar(probabilities.get(name) or 0, BEHAVIOUR_COLOURS[name][0], 52 * mm),
         Paragraph(f"<b>{(probabilities.get(name) or 0) * 100:.2f}%</b>", STYLE_BODY)]
        for name in ("Healthy", "Moderate", "Unhealthy")
    ], colWidths=[22 * mm, 56 * mm, 18 * mm])
    bars.setStyle(TableStyle([
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("ALIGN", (2, 0), (2, -1), "RIGHT"),
        ("LEFTPADDING", (0, 0), (-1, -1), 0),
        ("RIGHTPADDING", (0, 0), (-1, -1), 0),
        ("TOPPADDING", (0, 0), (-1, -1), 2),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 2)
    ]))

    right = [Paragraph("PREDICTION PROBABILITIES", STYLE_META_LABEL), Spacer(1, 3), bars]
    card = Table([[left, right]], colWidths=[70 * mm, 104 * mm])
    card.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, -1), colors.HexColor(tint)),
        ("BOX", (0, 0), (-1, -1), 0.75, colors.HexColor(colour)),
        ("LINEBEFORE", (0, 0), (0, -1), 4, colors.HexColor(colour)),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("LEFTPADDING", (0, 0), (-1, -1), 12),
        ("RIGHTPADDING", (0, 0), (-1, -1), 12),
        ("TOPPADDING", (0, 0), (-1, -1), 10),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 10)
    ]))

    return [card]


# ---- "Your Top Recommendations", the same cards as the AI Analysis page
# (RecommendationsBody.jsx): one card per flagged category plus a card for each model feature no
# flagged category covers, ranked (the top SHAP factor first, then the categories furthest above
# their usual range) and cut to the top 3.

CATEGORY_LABELS = {"Eating_Out": "Eating Out", "Loan_Repayment": "Loan Repayment", "Miscellaneous": "Other Spending"}

CATEGORY_TIPS = {
    "Entertainment": "Set a monthly limit for fun spending, cancel subscriptions you rarely use, and choose free activities sometimes.",
    "Eating_Out": "Eat at home more often and bring food from home instead of buying meals outside.",
    "Groceries": "Make a shopping list, compare prices and avoid buying things you don't need.",
    "Transport": "Walk, take public transport or share rides when you can, and plan trips to avoid extra travel.",
    "Utilities": "Switch off lights and devices when not in use, and check if there's a cheaper phone or internet plan.",
    "Rent": "Rent is usually fixed. When you can, compare cheaper options or share the cost.",
    "Healthcare": "Check if insurance, a family plan or a government clinic can cover some of these costs.",
    "Education": "Look for scholarships, discounts or lower-cost options.",
    "Insurance": "Compare plans and check that you're not paying twice for the same cover.",
    "Loan_Repayment": "Avoid borrowing more, and pay off the most expensive debt first.",
    "Miscellaneous": "Write down small purchases for a month to see where the money goes."
}

FEATURE_CARDS = {
    "Savings_Rate": {
        "title": "Maintain Your Savings Target", "label": "planned savings", "concern": "Low",
        "text": "Continue maintaining your current savings target. You may consider setting a specific goal to stay consistent.",
        "concern_title": "Increase Your Savings Target",
        "concern_text": "Try to raise your monthly savings target towards the typical range. Even a small increase builds a stronger financial buffer."
    },
    "Expense_Ratio": {
        "title": "Keep Your Total Spending in Check", "label": "total spending", "concern": "High",
        "text": "Continue monitoring your discretionary spending to stay within a healthy range.",
        "concern_title": "Reduce Your Total Spending",
        "concern_text": "Your total spending is high for your income. Review your spending across categories to find where you can cut back."
    },
    "Essential_Spending_Ratio": {
        "title": "Keep an Eye on Your Needs", "label": "spending on needs", "concern": "High",
        "text": "Continue monitoring your essential expenses (e.g., rent, groceries, transport) and keep enough income available for your savings goals.",
        "concern_title": "Review Your Spending on Needs",
        "concern_text": "A large share of your income goes to essential costs. Review recurring commitments such as housing and utilities where practical."
    }
}

LEVEL_WORDING = {
    "Low": ("Below Your Usual Range", "below the typical range"),
    "High": ("Above Your Usual Range", "above the typical range"),
    "Typical": ("Within Your Usual Range", "within your usual range")
}

CARD_LIMIT = 3

FEATURE_LEADS = {
    "Savings_Rate": "You plan to save",
    "Expense_Ratio": "You spent",
    "Essential_Spending_Ratio": "You spent on essentials"
}


def _rm(amount):
    return f"RM{amount:,.2f}"


def _pct(ratio):
    return f"{ratio * 100:.1f}%"


def _essential_other_spending(item):
    """Other spending made up only of categories the user marked Essential."""
    return item.get("category") == "Miscellaneous" and item.get("status") == "Review"


def _category_driver(item):
    if not item.get("has_reference_range"):
        return None
    return "Essential_Spending_Ratio" if item.get("is_essential") else "Expense_Ratio"


def _recommendation_cards(payload):
    features = payload.get("features") or {}
    income = features.get("Income") or 0
    levels = payload.get("feature_levels") or {}
    ranges = payload.get("feature_ranges") or {}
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
        goal = item.get("linked_goal")

        # Key line, the same as the app: what you spent, then the usual range and how far over.
        summary = f"You spent <b>{_rm(item['amount'])}</b> ({_pct(item['percent_of_income'])} of income)"
        if has_range:
            summary += (
                f"<br/><font color='#5b7185'>Most people with your income: {_rm(ref['q25'] * income)} – {_rm(usual_max)} · </font>"
                f"<font color='#dc2626'><b>{_rm(more)} over</b></font>"
            )

        if has_range:
            tip = CATEGORY_TIPS.get(item["category"], f"Consider setting a lower monthly budget for {label.lower()}.")
            why = f"The range is what most people with a similar income spend on {label.lower()}."
            parts = [
                f"{part['category'].replace('_', ' ')} ({_rm(part['amount'])})"
                for part in item.get("breakdown") or []
                if part["category"] != "Miscellaneous"
            ]
            if parts:
                why += f" This is made up of {', '.join(parts)}."
            if _essential_other_spending(item):
                why += " The categories in it are marked Essential, so it isn't part of the cuts. You can change this in Settings."
            elif item["category"] == "Miscellaneous" and any(
                part.get("spending_type") == "Essential" for part in item.get("breakdown") or []
            ):
                why += " Only the categories marked Discretionary are reduced; the ones marked Essential are kept as they are."
            elif item.get("is_essential"):
                if item["category"] != "Rent":
                    why += (
                        f" This is a need, so it isn't part of the cuts. If you can bring it down to the usual "
                        f"{_rm(usual_max)}, you would have {_rm(more)} more each month."
                    )
            elif goal:
                why += (
                    f" Part of this is linked to your {goal['name']} goal ({_rm(goal['remaining_amount'])} "
                    f"left to save), so check that goal before cutting it."
                )
        else:
            tip = (
                f"{label} spending is associated with your {goal['name']} goal. Review your remaining goal balance "
                f"({_rm(goal['remaining_amount'])} left to save) before changing this spending."
                if goal else
                "Review whether this is a one-time or recurring expense, as there's no usual range to suggest a target amount from."
            )
            why = (
                f"This is a large enough share of your income to flag, although there's no usual range "
                f"to compare this category against."
            )

        footer = None
        if item.get("status") == "Reduce":
            footer = (
                f"Try spending: <b>{_rm(item.get('suggested_amount') or 0)}/month</b> (25% less) &nbsp;·&nbsp; "
                f"Extra you can save: <font color='#059669'><b>{_rm(item.get('redirected_amount') or 0)}/month</b></font>"
            )

        driver = _category_driver(item)
        cards.append({
            # "Other Spending" already ends in "Spending"
            "title": f"Review {label}" if label.endswith("Spending") else f"Review {label} Spending",
            "badge": "Above Your Usual Range" if has_range else "Worth Reviewing",
            "flagged": True,
            "top": bool(driver) and driver == top_feature,
            "excess": (item["percent_of_income"] - ref.get("q75", 0)) if has_range else item["percent_of_income"],
            "summary": summary, "tip": tip, "why": why, "footer": footer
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
        ref = ranges.get(feature)
        summary = f"{FEATURE_LEADS[feature]} <b>{_rm(value * income)}</b> ({_pct(value)} of income)"
        if ref:
            summary += f"<br/><font color='#5b7185'>Most people with your income: {_rm(ref['q25'] * income)} – {_rm(ref['q75'] * income)}</font>"

        cards.append({
            "title": meta["concern_title"] if concern else meta["title"],
            "badge": badge,
            "flagged": concern,
            # The star goes on the top SHAP factor even when it's good news
            "top": is_top,
            "excess": 0,
            "summary": summary,
            "tip": meta["concern_text"] if concern else meta["text"],
            "why": (
                f"Your {meta['label']} is {_pct(value)} of your income, which is {phrase}"
                + (f" and was the strongest factor in your {behaviour} classification." if is_top else ".")
                + (" Spending below the usual range is not a problem; it is shown for comparison only."
                   if level == "Low" and feature != "Savings_Rate" else "")
            ),
            "footer": None
        })

    cards.sort(key=lambda card: (0 if card["top"] else 1 if card["flagged"] else 2, -card["excess"]))

    # Like the app, only the first card tied to the top SHAP factor gets the marker (two wants can
    # both belong to Total Spending).
    marked = False
    for card in cards:
        if card["top"] and not marked:
            marked = True
        else:
            card["top"] = False

    return cards[:CARD_LIMIT]


STYLE_CARD_TITLE = ParagraphStyle(
    "CardTitle", parent=styles["Normal"], fontName="Helvetica-Bold",
    fontSize=10.5, leading=14, textColor=TEXT_HEAD
)
STYLE_SMALL = ParagraphStyle(
    "Small", parent=styles["Normal"], fontName="Helvetica",
    fontSize=8.5, leading=12, textColor=TEXT_MUTED
)
STYLE_SMALL_RIGHT = ParagraphStyle("SmallRight", parent=STYLE_SMALL, alignment=2)
STYLE_MODEL_NOTE = ParagraphStyle(
    "ModelNote", parent=styles["Normal"], fontName="Helvetica",
    fontSize=7.5, leading=10, textColor=TEXT_MUTED
)
STYLE_CARD_LABEL = ParagraphStyle(
    "CardLabel", parent=styles["Normal"], fontName="Helvetica-Bold",
    fontSize=7.5, leading=11, textColor=TEXT_MUTED, spaceBefore=5
)


def _recommendation_card_elements(payload):
    elements = []

    for card in _recommendation_cards(payload):
        badge_colour = "#dc2626" if card["flagged"] else "#059669"
        # Same order as the app's cards: key line, tip, SHAP marker, then the details behind "Why?
        body = [
            Paragraph(f"{card['title']} &nbsp;<font size=8 color='{badge_colour}'>{card['badge']}</font>", STYLE_CARD_TITLE),
            Spacer(1, 2),
            Paragraph(card["summary"], STYLE_BODY),
            Paragraph(f"<b>Tip:</b> {card['tip']}", STYLE_BODY)
        ]
        if card["top"]:
            body.append(Paragraph("<font color='#4A6580'><b>&#8226; Biggest factor in your result (SHAP)</b></font>", STYLE_BODY))
        body += [
            Paragraph("WHY?", STYLE_CARD_LABEL),
            Paragraph(card["why"], STYLE_SMALL)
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


def _why_elements(payload, heading_style):
    elements = []
    behaviour = payload["spending_behaviour"]
    shap_explanation = payload.get("shap_explanation") or {}
    plotted = payload.get("shap_feature_values") or {}

    if shap_explanation:
        elements.append(_heading("Why (SHAP Explanation)", heading_style))

        if payload.get("shap_waterfall_png"):
            image = Image(io.BytesIO(base64.b64decode(payload["shap_waterfall_png"])))
            ratio = image.imageHeight / image.imageWidth
            image.drawWidth = 150 * mm
            image.drawHeight = 150 * mm * ratio
            elements.append(image)
            elements.append(Spacer(1, 6))

        elements.append(Paragraph("IN PLAIN WORDS", STYLE_CARD_LABEL))
        elements.append(Paragraph(
            "The number in brackets is each figure's SHAP value, the same as its bar in the plot.", STYLE_SMALL
        ))

        for feature, value in sorted(shap_explanation.items(), key=lambda item: abs(item[1]), reverse=True):
            ratio_value = plotted.get(feature)
            ratio_text = f" ({ratio_value:.2f}%)" if ratio_value is not None else ""
            direction = "raised" if value >= 0 else "lowered"
            arrow, colour = ("&#8593;", "#dc2626") if value >= 0 else ("&#8595;", "#2563eb")
            elements.append(Paragraph(
                f"<font color='{colour}'><b>{arrow}</b></font>&nbsp; {SHAP_LABELS.get(feature, feature)}{ratio_text} "
                f"{direction} your chance of being {behaviour} {_shap_strength(value)} "
                f"<font color='{colour}'><b>({value:+.2f})</b></font>",
                STYLE_BODY
            ))

        top = max(shap_explanation.items(), key=lambda item: abs(item[1]))[0]
        predicted = (payload.get("probabilities") or {}).get(behaviour) or 0
        base = predicted - sum(shap_explanation.values())
        elements.append(Spacer(1, 8))
        elements.append(Paragraph(
            f"So your <b>{SHAP_LABELS.get(top, top)}</b> was the main reason for your {behaviour} result, "
            f"and the recommendations start with it.",
            STYLE_BODY
        ))
        # Own light box, a little apart from the summary line above
        elements.append(Spacer(1, 10))
        elements.append(_box([Paragraph(
            f"<font color='#5b7185'><b>How to read the plot:</b> start at the bottom, which is the average person "
            f"({base * 100:.0f}% chance of being {behaviour}). Each bar is one of your figures (a share of your income): red bars raise your "
            f"chance, blue bars lower it, and longer bars matter more. The top is where you end up "
            f"({predicted * 100:.0f}%).</font>",
            STYLE_BODY
        )]))

    return elements


def _top_recommendation_elements(payload, heading_style):
    intro = "Up to 3 suggestions, most important first."
    if any(card["top"] for card in _recommendation_cards(payload)):
        intro += (f" The one marked <b>Biggest factor in your result (SHAP)</b> affected your "
                  f"{payload['spending_behaviour']} result the most.")

    return [
        _heading("Your Top Recommendations", heading_style),
        Paragraph(intro, STYLE_INTRO),
    ] + _recommendation_card_elements(payload)


# The AI part of the period report: a full section for each month in the period.
def _ai_summary_elements(user_id, month_list):
    rows = _analysis_rows(user_id, month_list)
    elements = [_heading("Spending Analysis", STYLE_SECTION)]

    if not rows:
        elements.append(Paragraph("No spending analysis was run in this period.", STYLE_BODY))
        return elements

    for row in rows:
        detail = get_assessment_detail(user_id, row["prediction_id"])

        if not detail:
            continue

        payload = _build_assessment_payload(user_id, detail)
        run_on = _run_on(row["created_at"])
        elements.append(Paragraph(
            f"{_month_label(row['analysed_month'])} &nbsp;<font size=8.5 color='#5b7185'>(latest analysis, run on {run_on})</font>",
            STYLE_MONTH_HEADING
        ))
        elements.extend(_full_analysis_elements(payload, STYLE_SUBHEADING, payload.get("stability")))
        elements.append(Spacer(1, 8))

    return elements

def _build_pdf(user, groups, month_list, title="Financial Report"):
    buffer = io.BytesIO()

    if not month_list:
        period_label = "-"
    elif len(month_list) == 1:
        period_label = _month_label(month_list[0])
    else:
        period_label = f"{_month_label(month_list[0])} to {_month_label(month_list[-1])}"

    # title/author are the PDF's own properties: the browser tab shows the title (without it, the
    # tab says "(anonymous)" or "untitled").
    doc = SimpleDocTemplate(
        buffer, pagesize=A4,
        topMargin=18 * mm, bottomMargin=18 * mm,
        leftMargin=18 * mm, rightMargin=18 * mm,
        title=f"Finlytics {title} - {period_label}",
        author="Finlytics", subject=title, creator="Finlytics"
    )

    story = _report_header(title, [
        ("Report For", f"{user['name']}<br/>{user['email']}"),
        ("Period", period_label),
        ("Generated", date.today().strftime('%d %B %Y'))
    ])

    # Rendered in the same order the section checkboxes are presented in the Export Report modal.
    if "financial_summary" in groups:
        story.extend(_financial_summary_elements(user["user_id"], month_list))

    if "spending_by_category" in groups:
        story.extend(_spending_by_category_elements(user["user_id"], month_list))

    if "budget_vs_actual" in groups:
        story.extend(_budget_elements(user["user_id"], month_list))

    # One compact block: result, why (SHAP) and top recommendations.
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
            "Generated by Finlytics. This report is generated based on the "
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

    # type=spending|analysis picks one of the two reports; groups= (a
    # list of sections) is still accepted for older clients
    report_type = REPORT_TYPES.get(request.args.get("type", ""))

    if report_type:
        groups = list(report_type["groups"])
        if request.args.get("include_transactions") == "1":
            groups.append("transaction_details")
    else:
        groups = [group for group in request.args.get("groups", "").split(",") if group]

    invalid_groups = [group for group in groups if group not in VALID_GROUPS]

    if invalid_groups:
        return jsonify({"error": f"Unknown report section(s): {', '.join(invalid_groups)}"}), 400

    if not groups:
        return jsonify({"error": "Select at least one section to include in the report."}), 400

    # Two mutually exclusive ways to scope the period: a fixed "last N months ending today" window
    # (This Month/Last 3/Last 6), or an explicit from/to range (Custom).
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
        buffer = _build_pdf(user, groups, month_list, report_type["title"] if report_type else "Financial Report")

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
# Prediction Report (PDF) - one saved Monthly or Quick Analysis
# ==========================================================
# The amounts it used, the result, why (SHAP plot and plain words) and the top recommendations.

# ---- Extra sections for the single-analysis PDF, matching the Monthly / Quick Analysis page
# (RecommendationsBody.jsx) ----

# Set by app.py at start-up (the deployed model's offline results)
MODEL_BENCHMARK = None

WANT_CATEGORIES = ("Entertainment", "Eating_Out", "Miscellaneous")


def _label(category):
    return CATEGORY_LABELS.get(category, category.replace("_", " "))


def _run_on(created_at):
    """'2026-11-18T07:40:12' -> '18 Nov 2026, 07:40' (same style as 'Generated')."""
    try:
        return datetime.fromisoformat(created_at).strftime("%d %b %Y, %H:%M")
    except (TypeError, ValueError):
        return (created_at or "")[:16].replace("T", " ")


def _box(paragraphs, background="#F8FAFC", line="#4A6580"):
    box = Table([[paragraphs]], colWidths=[174 * mm])
    box.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, -1), colors.HexColor(background)),
        ("BOX", (0, 0), (-1, -1), 0.75, BORDER),
        ("LINEBEFORE", (0, 0), (0, -1), 3, colors.HexColor(line)),
        ("LEFTPADDING", (0, 0), (-1, -1), 10),
        ("RIGHTPADDING", (0, 0), (-1, -1), 10),
        ("TOPPADDING", (0, 0), (-1, -1), 7),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 7)
    ]))
    return box


def _model_and_stability_elements(stability):
    cells = []

    if stability and stability.get("versions"):
        same = stability["same_category"]
        versions = stability["versions"]
        change = stability.get("change") or 0.02
        cells.append([
            Paragraph("PREDICTION STABILITY (SENSITIVITY ANALYSIS)", STYLE_META_LABEL),
            Paragraph(f"<b>{same / versions * 100:.0f}% stable</b>", STYLE_CARD_TITLE),
            Paragraph(
                f"The category stayed the same for {same} of {versions} slightly changed versions of your "
                f"amounts (&plusmn;{change * 100:.0f}%).", STYLE_SMALL
            )
        ])

    # The model's offline results are kept as one small grey note below the stability card instead
    # of a card of their own, so the technical figures don't distract regular readers.
    note = []
    benchmark = MODEL_BENCHMARK or {}
    if benchmark.get("test_macro_f1") and benchmark.get("test_accuracy"):
        note = [Spacer(1, 4), Paragraph(
            f"About the model: TabPFN model using {benchmark.get('reference_profiles') or 2000:,} "
            f"reference profiles; {benchmark['test_macro_f1'] * 100:.1f}% macro F1 "
            f"({benchmark['test_accuracy'] * 100:.2f}% accuracy) on "
            f"{benchmark.get('test_users') or 4000:,} independent test profiles.",
            STYLE_MODEL_NOTE
        )]

    if not cells:
        return note

    gap = 4 * mm
    width = (174 * mm - gap * (len(cells) - 1)) / len(cells)
    row, widths = [], []
    for index, cell in enumerate(cells):
        if index:
            row.append("")
            widths.append(gap)
        row.append(cell)
        widths.append(width)

    boxes = Table([row], colWidths=widths)
    style = [("VALIGN", (0, 0), (-1, -1), "TOP"), ("TOPPADDING", (0, 0), (-1, -1), 7),
             ("BOTTOMPADDING", (0, 0), (-1, -1), 8), ("LEFTPADDING", (0, 0), (-1, -1), 10)]
    for column in range(0, len(row), 2):
        style.append(("BOX", (column, 0), (column, 0), 0.75, BORDER))
    boxes.setStyle(TableStyle(style))

    return [Spacer(1, 6), boxes] + note


def _money_breakdown_elements(payload, heading=None):
    heading = heading or STYLE_SECTION
    features = payload.get("features") or {}
    income = features.get("Income") or 0
    categories = (payload.get("spending_plan") or {}).get("categories") or []
    needs = sum(item["amount"] for item in categories if item.get("is_essential"))
    wants = sum(item["amount"] for item in categories if item["category"] in ("Entertainment", "Eating_Out"))
    other = sum(
        item["amount"] for item in categories
        if not item.get("is_essential") and item["category"] not in ("Entertainment", "Eating_Out")
    )
    # Same rule as the model: only the savings left after spending count
    saving = min(features.get("Desired_Savings") or 0, max(income - needs - wants - other, 0))
    left = income - needs - wants - other - saving
    share = lambda amount: _pct(amount / income) if income else "-"
    parts = [
        (name, amount, colour) for name, amount, colour in (
            ("Needs", needs, "#2a78d6"), ("Wants", wants, "#eb6834"), ("Other", other, "#6250d6"),
            ("Saving", saving, "#1baf7a"), ("Left over", max(left, 0), "#b8c2cc")
        ) if amount > 0
    ]

    # Stacked bar of the month's money (scaled to income, or to the total when spending and saving
    # add up to more than income).
    total = max(income, sum(amount for _, amount, _ in parts)) or 1
    bar = Drawing(174 * mm, 12)
    bar.hAlign = "CENTER"   # lines up with the tables below it
    x = 0
    for _, amount, colour in parts:
        width = 174 * mm * amount / total
        bar.add(Rect(x, 0, max(width - 1.5, 0.5), 12, fillColor=colors.HexColor(colour), strokeColor=None))
        x += width

    rows = [["", "Part", "Amount (RM)", "Share of Income"]]
    for name, amount, colour in parts:
        rows.append([_swatch(colour), name, f"{amount:,.2f}", share(amount)])

    if left < 0:
        insight = f"You plan to use <b>{_rm(-left)} more</b> than the money you have this month."
    elif saving <= 0 < left:
        insight = (
            f"You have <b>{_rm(left)}</b> ({share(left)}) left over, but no savings target is set, so your savings "
            f"rate counts as 0% and lowers your result. Set a monthly savings target to count the money you keep."
        )
    elif wants >= needs * 0.5:
        insight = f"You spend <b>{_rm(wants)}</b> on wants, which is {share(wants)} of your money, compared with <b>{_rm(saving)}</b> saved."
    else:
        insight = f"Most of your spending goes on needs. You save <b>{_rm(saving)}</b> ({share(saving)})."

    # Kept on one page, so the summary box is never split from its table
    elements = [KeepTogether([
        _heading("Where Your Money Goes", heading),
        Paragraph(
            f"Money in (income or allowance): <b>{_rm(income)}</b> &nbsp;·&nbsp; "
            f"Monthly savings target: <b>{_rm(features.get('Desired_Savings') or 0)}</b>",
            STYLE_INTRO
        ),
        bar,
        Spacer(1, 8),
        _table(rows, [10 * mm, 60 * mm, 52 * mm, 52 * mm], align_right_cols=[2, 3]),
        Spacer(1, 6),
        _box([Paragraph(insight, STYLE_BODY)], background="#F8FAFC", line="#d97706")
    ])]

    # Same note as the app when the savings target doesn't fit in what's left after spending (it
    # used to sit under Amounts Used).
    desired = features.get("Desired_Savings") or 0
    spent = needs + wants + other
    if income > 0 and desired > 0 and desired + spent > income:
        affordable = max(min(desired, income - spent), 0)
        note = (
            f"<b>Note:</b> After your spending ({_rm(spent)}), only {_rm(affordable)} of your income "
            f"({_rm(income)}) is left, which is less than your {_rm(desired)} savings target. So this "
            f"analysis counts your savings as {_rm(affordable)}."
            if affordable > 0 else
            f"<b>Note:</b> Your spending ({_rm(spent)}) is already more than your income ({_rm(income)}), "
            f"so there is nothing left for your {_rm(desired)} savings target. So this analysis counts your "
            f"savings as RM0.00."
        )
        elements.append(Spacer(1, 6))
        elements.append(_box([Paragraph(note, STYLE_BODY)], background="#FEF2F2", line="#dc2626"))

    funded = payload.get("savings_funded_categories") or []
    if funded:
        parts = ", ".join(f"<b>{_rm(item['amount'])}</b> on {_label(item['category'])}" for item in funded)
        elements.append(Spacer(1, 4))
        elements.append(Paragraph(
            f"Paid from your savings goals this month (not counted above): {parts}. This was money you had "
            f"already saved, not this month's income.",
            STYLE_BODY
        ))

    return elements


def _overview_and_wants_elements(payload, heading=None):
    heading = heading or STYLE_SECTION
    features = payload.get("features") or {}
    income = features.get("Income") or 0
    categories = (payload.get("spending_plan") or {}).get("categories") or []

    # The Overview count boxes are left out of the PDF: Your Spending Categories already shows
    # each category's status.
    elements = []

    # Other spending the user marked Essential isn't a want
    want_items = [item for item in categories if item["category"] in WANT_CATEGORIES and item.get("reference_range")
                  and not _essential_other_spending(item)]

    if not want_items:
        return elements

    elements.append(_heading("Your Unnecessary Spending", heading))
    elements.append(Paragraph("Spending on things you <b>want</b> (not need) that is more than usual.", STYLE_INTRO))
    excess = sum(max(item["amount"] - item["reference_range"]["q75"] * income, 0) for item in want_items)

    if excess <= 0:
        total = sum(item["amount"] for item in want_items)
        elements.append(_box([Paragraph(
            f"<b>Your spending on wants is normal.</b> You spend {_rm(total)} a month on eating out, entertainment "
            f"and other spending, which is normal for people with the same monthly money as you.",
            STYLE_BODY
        )], background="#ECFDF5", line="#059669"))
        return elements

    elements.append(_box([Paragraph(
        f"You could save up to <b>{_rm(excess)} a month</b> if you spent on eating out, entertainment and other "
        f"spending like most people with the same monthly money (income or allowance) as you.",
        STYLE_BODY
    )], background="#FFF7ED", line="#d97706"))
    elements.append(Spacer(1, 6))
    rows = [["Category", "You Spend (RM)", "Most People (RM)", "Next Month"]]
    for item in want_items:
        usual = item["reference_range"]["q75"] * income
        if item.get("status") == "Reduce":
            step = f"Try {_rm(item['suggested_amount'])} (25% less)"
        elif item["amount"] > usual:
            step = "Review"
        else:
            step = "Within your usual range"
        rows.append([_label(item["category"]), f"{item['amount']:,.2f}", f"up to {usual:,.2f}", step])

    elements.append(_table(rows, [42 * mm, 34 * mm, 38 * mm, 60 * mm], align_right_cols=[1, 2]))

    return elements


def _category_badge(item):
    if item.get("status") == "Reduce":
        return "Above Your Usual Range"
    if item.get("status") == "Review":
        return "Worth Reviewing"
    if item.get("status") == "No Reference Range" or not item.get("has_reference_range"):
        return "No Usual Range to Compare"
    if item.get("level") == "Low":
        return "Below Your Usual Range"
    return "Within Your Usual Range"


def _spending_category_elements(payload, heading=None):
    heading = heading or STYLE_SECTION
    categories = (payload.get("spending_plan") or {}).get("categories") or []
    rows = [["Category", "Amount (RM)", "Share of Income", "Compared With Usual"]]
    has_below = False
    # Same as the app: categories with no spending are left out
    for item in [item for item in categories if (item.get("amount") or 0) > 0]:
        badge = _category_badge(item)
        has_below = has_below or badge == "Below Your Usual Range"
        colour = {"Above Your Usual Range": "#dc2626", "Worth Reviewing": "#d97706",
                  "Within Your Usual Range": "#059669"}.get(badge, "#6B7280")
        rows.append([
            _label(item["category"]), f"{item['amount']:,.2f}", _pct(item["percent_of_income"]),
            Paragraph(f"<font color='{colour}'><b>{badge}</b></font>", STYLE_SMALL)
        ])

    return [
        _heading("Your Spending Categories", heading),
        Paragraph(
            "How much you spent in each category this month, compared with what people with the same monthly "
            "money usually spend. Categories with no spending are not shown."
            + (" \u201cBelow Your Usual Range\u201d is not a problem: it only means you spent less than most "
               "people with your income." if has_below else ""),
            STYLE_INTRO
        ),
        _table(rows, [44 * mm, 34 * mm, 34 * mm, 62 * mm], align_right_cols=[1, 2])
    ]


# ---- Suggested Financial Plan, the same as the app: a Current -> Suggested table when there are
# wants to cut, or Priority 1-3 when there's nothing to cut.

def _priority_box(icon, label, text, note, warning=False):
    colour = "#d97706" if warning else "#4A6580"
    box = Table([[[
        Paragraph(f"<font color='{colour}'><b>{icon}</b></font>&nbsp; "
                  f"<font size=7.5 color='#5b7185'><b>{label.upper()}</b></font>", STYLE_BODY),
        Paragraph(f"<b>{text}</b>", STYLE_CARD_TITLE),
        Paragraph(note, STYLE_SMALL)
    ]]], colWidths=[174 * mm])
    box.setStyle(TableStyle([
        ("BOX", (0, 0), (-1, -1), 0.75, BORDER),
        ("LINEBEFORE", (0, 0), (0, -1), 3, colors.HexColor(colour)),
        ("LEFTPADDING", (0, 0), (-1, -1), 10),
        ("RIGHTPADDING", (0, 0), (-1, -1), 10),
        ("TOPPADDING", (0, 0), (-1, -1), 7),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 7)
    ]))
    return [box, Spacer(1, 6)]


def _join_names(names):
    return f"{', '.join(names[:-1])} and {names[-1]}" if len(names) > 1 else names[0]


def _compared(level):
    return {"Low": "below", "High": "above"}.get(level, "within")


def _plan_priorities(payload):
    """Priority 1-3 for a plan with no reductions, as (label, title, description, warning) - the same text as RecommendationsBody.jsx."""

    plan = payload.get("spending_plan") or {}
    categories = plan.get("categories") or []
    savings = plan.get("savings") or {}
    features = payload.get("features") or {}
    income = features.get("Income") or 0
    ranges = payload.get("feature_ranges") or {}
    levels = payload.get("feature_levels") or {}
    priorities = []

    # ---- 1. Spending ----
    flagged = [item for item in categories if item.get("status") in ("Reduce", "Review")]
    if not flagged:
        priorities.append(("Priority 1 · Spending", "No Spending Above the Usual Range",
                           "None of your spending categories is above its usual range. "
                           "Keep following your current spending habits.", False))
    else:
        first = flagged[0]
        label = _label(first["category"])
        title = f"Review Your {_join_names([_label(item['category']) for item in flagged])} Spending"
        if not first.get("has_reference_range"):
            text = (f"Your monthly {label.lower()} spending is {_rm(first['amount'])} "
                    f"({_pct(first['percent_of_income'])} of income). There is no usual range to compare it "
                    f"with, so check whether it is a one-time or recurring cost.")
        else:
            usual_max = first["reference_range"]["q75"] * income
            text = (f"Your monthly {label.lower()} spending is {_rm(first['amount'])}, which is "
                    f"{_rm(max(first['amount'] - usual_max, 0))} above the usual upper range of {_rm(usual_max)}.")
            if first.get("is_essential") or _essential_other_spending(first):
                needs = "healthcare needs" if first["category"] == "Healthcare" else "essential needs"
                text += (f" Consider reviewing these expenses where possible without compromising your {needs}. "
                         f"No automatic reduction is applied to essential expenses.")
        priorities.append(("Priority 1 · Spending", title, text, True))

    # ---- 2. Savings ----
    level = levels.get("Savings_Rate")
    saving_range = ranges.get("Savings_Rate")
    low = level == "Low"
    text = (f"Your monthly savings target is {_rm(savings.get('current_amount') or 0)} "
            f"({_pct(savings.get('current_rate') or 0)} of income)")
    if saving_range:
        text += (f", which is {_compared(level)} the usual range of {_rm(saving_range['q25'] * income)} – "
                 f"{_rm(saving_range['q75'] * income)}.")
    else:
        text += "."
    if low and saving_range:
        text += f" Try to save at least {_rm(saving_range['q25'] * income)} a month to build a stronger financial buffer."
    else:
        text += " Continue maintaining this target to support your financial goals."
    priorities.append(("Priority 2 · Savings",
                       "Increase Your Monthly Savings Target" if low else "Maintain Your Monthly Savings Target",
                       text, low))

    # ---- 3. Monitoring ----
    total_level = levels.get("Expense_Ratio") or "Typical"
    needs_level = levels.get("Essential_Spending_Ratio") or "Typical"
    text = (f"Your total spending is {_rm((features.get('Expense_Ratio') or 0) * income)}, while essential "
            f"spending is {_rm((features.get('Essential_Spending_Ratio') or 0) * income)}. ")
    if levels:
        text += (f"Both are {_compared(total_level)} their usual ranges. " if total_level == needs_level else
                 f"Total spending is {_compared(total_level)} its usual range, and essential spending is "
                 f"{_compared(needs_level)} its usual range. ")
    text += "Continue monitoring your expenses and review your spending behaviour each month."
    priorities.append(("Priority 3 · Monitoring", "Monitor Your Monthly Spending", text, False))

    return priorities


def _financial_plan_elements(payload, heading=None):
    heading = heading or STYLE_SECTION
    plan = payload.get("spending_plan") or {}
    categories = plan.get("categories") or []
    savings = plan.get("savings") or {}
    features = payload.get("features") or {}
    income = features.get("Income") or 0
    ranges = payload.get("feature_ranges") or {}
    elements = [_heading("Suggested Financial Plan", heading)]
    reducible = [item for item in categories if item.get("status") == "Reduce"]

    if reducible:
        elements.append(Paragraph(
            "This plan suggests adjustments to discretionary spending to help reduce your expenses and increase "
            "potential savings. Essential expenses remain unchanged, but those above their usual ranges are "
            "highlighted for review.",
            STYLE_INTRO
        ))

        rows = [["Category", "Current (RM)", "Suggested (RM)"],
                ["Savings", f"{savings.get('current_amount') or 0:,.2f}", f"{savings.get('suggested_amount') or 0:,.2f}"]]
        # Categories with no spending are left out, as in the app
        for item in [item for item in categories if (item.get("amount") or 0) > 0]:
            suggested = (
                Paragraph("<font color='#d97706'><b>Review spending*</b></font>", STYLE_SMALL_RIGHT)
                if item.get("status") == "Review" else f"{item.get('suggested_amount') or 0:,.2f}"
            )
            rows.append([_label(item["category"]), f"{item['amount']:,.2f}", suggested])
        elements.append(_table(rows, [74 * mm, 50 * mm, 50 * mm], align_right_cols=[1, 2]))

        if any(item.get("status") == "Review" for item in categories):
            elements.append(Spacer(1, 3))
            elements.append(Paragraph(
                "* An essential expense above its usual range. It is not reduced automatically, "
                "so check it yourself and change it if you can.", STYLE_SMALL
            ))

        current_saving = savings.get("current_amount") or 0
        suggested_saving = savings.get("suggested_amount") or 0
        freed = savings.get("total_redirected") or 0
        lines = [
            Paragraph("<b>If you follow this plan:</b>", STYLE_BODY),
            Paragraph(f"Money freed from discretionary spending: <b>{_rm(freed)}/month</b>", STYLE_BODY),
            Paragraph(f"Savings: <b>{_rm(current_saving)} &#8594; {_rm(suggested_saving)}/month</b>", STYLE_BODY)
        ]
        # Savings can't be more than the income left after spending, so part of the money freed
        # first covers any overspending.
        target = features.get("Desired_Savings") or 0
        if suggested_saving < target - 0.005:
            lines.append(Paragraph(
                f"This is the savings you can reach with this plan, not your full {_rm(target)} savings target.",
                STYLE_SMALL
            ))
        covered = freed - (suggested_saving - current_saving)
        if covered > 0.005:
            lines.append(Paragraph(
                f"{_rm(covered)} of the money freed first covers spending above your income, so your "
                f"savings go up by {_rm(suggested_saving - current_saving)}.", STYLE_SMALL
            ))
        lines += [
            Paragraph(f"Savings rate: <b>{_pct(savings.get('current_rate') or 0)} &#8594; "
                      f"{_pct(savings.get('suggested_rate') or 0)}</b>", STYLE_BODY),
            Paragraph(f"Share of income spent: <b>{_pct(features.get('Expense_Ratio') or 0)} &#8594; "
                      f"{_pct((plan.get('projected') or {}).get('expense_ratio') or 0)}</b>", STYLE_BODY)
        ]
        # The "how to apply" line sits inside the box, so it can never be left alone on an
        # otherwise empty page.
        lines.append(Spacer(1, 3))
        lines.append(Paragraph(
            "To apply this plan to your budget, open this analysis in Financial History and use "
            "Try Suggested Plan." if payload.get("analysed_month") else
            "This plan is based on amounts entered in Quick Analysis, so it can't be applied to your "
            "budget. Run a Monthly Analysis to get a plan you can apply.", STYLE_SMALL
        ))
        elements.append(Spacer(1, 6))
        elements.append(_box(lines, background="#ECFDF5", line="#059669"))

        return elements

    # ---- No reductions: Priority 1-3 (same text as the app) ----
    elements.append(Paragraph(
        "Your discretionary spending is within the usual ranges, so no automatic reductions are suggested. "
        "Instead, focus on maintaining your savings target, reviewing essential expenses where appropriate, "
        "and monitoring your monthly spending.",
        STYLE_INTRO
    ))

    for label, title, description, warning in _plan_priorities(payload):
        elements += _priority_box("&#8226;" if not warning else "!", label, title, description, warning)

    return elements


def _full_analysis_elements(payload, heading, stability=None):
    """Every part of the Monthly / Quick Analysis page, in the same order: result, stability and model note, where your money goes, why (SHAP), overview and unnecessary spending, top recommendations and spending categories, then the Suggested Financial Plan (its Apply to Budget step only works in the app)."""

    elements = _result_elements(payload)
    elements += _model_and_stability_elements(stability)
    elements += _money_breakdown_elements(payload, heading)
    elements += _why_elements(payload, heading)
    elements += _overview_and_wants_elements(payload, heading)
    elements += _top_recommendation_elements(payload, heading)
    elements += _spending_category_elements(payload, heading)
    elements += _financial_plan_elements(payload, heading)

    return elements


def _pdf_footer(canvas, doc_):
    canvas.saveState()
    canvas.setFont("Helvetica", 7.5)
    canvas.setFillColor(TEXT_MUTED)
    canvas.drawString(
        18 * mm, 12 * mm,
        "Generated by Finlytics. This report is generated based on the "
        "financial information recorded in the system."
    )
    canvas.drawRightString(A4[0] - 18 * mm, 12 * mm, f"Page {doc_.page}")
    canvas.restoreState()


def _build_prediction_pdf(user, payload, stability=None):
    buffer = io.BytesIO()
    month = payload.get("analysed_month")
    analysis_type = f"Monthly Analysis ({_month_label(month)})" if month else "Quick Analysis"

    # Shown on the browser tab when the PDF is opened (see _build_pdf)
    doc = SimpleDocTemplate(
        buffer, pagesize=A4,
        topMargin=18 * mm, bottomMargin=18 * mm,
        leftMargin=18 * mm, rightMargin=18 * mm,
        title=f"Finlytics Spending Analysis Report - {analysis_type}",
        author="Finlytics", subject="Spending Analysis Report", creator="Finlytics"
    )
    created_at = _run_on(payload.get("created_at"))
    story = _report_header("Spending Analysis Report", [
        ("Report For", f"{user['name']}<br/>{user['email']}"),
        ("Analysis", analysis_type),
        ("Run On", created_at),
        ("Generated", date.today().strftime('%d %b %Y'))
    ])

    # Same note as the app's saved analysis page: the prediction and SHAP are stored, the ranges /
    # plan / goals are worked out today.
    story.append(Paragraph(
        f"The spending behaviour prediction and SHAP explanation are from the original analysis "
        f"(run on {created_at}), while spending ranges, recommendations and savings goals use your "
        f"latest data (as of {date.today().strftime('%d %b %Y')}).",
        STYLE_SMALL
    ))

    story.append(_heading("Result", STYLE_SECTION))
    story.extend(_result_elements(payload))
    story.extend(_model_and_stability_elements(stability))

    # Amounts Used is left out: income and the savings target are shown in Where Your Money Goes,
    # and each category's amount in Your Spending Categories.
    story.extend(_money_breakdown_elements(payload, STYLE_SECTION))

    # Same order as the app: why, overview, then the recommendations
    story.extend(_why_elements(payload, STYLE_SECTION))
    story.extend(_overview_and_wants_elements(payload))
    story.extend(_top_recommendation_elements(payload, STYLE_SECTION))
    story.extend(_spending_category_elements(payload))
    story.extend(_financial_plan_elements(payload))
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

    # get_assessment_detail only returns the prediction if it belongs to this user.
    detail = get_assessment_detail(user_id, prediction_id)

    if not detail:
        return jsonify({"error": "No matching record was found."}), 404

    try:
        payload = _build_assessment_payload(user_id, detail)
        buffer = _build_prediction_pdf(user, payload, payload.get("stability"))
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