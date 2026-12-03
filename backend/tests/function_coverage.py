"""Prints line and branch coverage for each function under white-box test.

Run from backend/ after:  python -m pytest tests -v --cov=. --cov-branch --cov-report=json
"""
import json

TARGETS = {
    "preprocessing.py": ["compute_financial_profile"],
    "recommendation.py": ["determine_level", "build_spending_plan", "generate_recommendations",
                          "get_top_shap_feature", "describe_shap_explanation"],
    "expenses.py": ["create_expense", "_resolve_funded_by_goal_id"],
    "savings_goals.py": ["_parse_goal_fields", "contribute"],
    "budgets.py": ["set_budget", "view_budgets"],
    "database.py": ["_ensure_recurring_for_month"],
    "auth.py": ["login"],
    "categories.py": ["add_category"],
    "settings.py": ["_parse_recurring_item", "change_password"],
}

with open("coverage.json", encoding="utf-8") as f:
    files = json.load(f)["files"]

print(f"{'File':<18}{'Function':<29}{'Lines':>9}{'Branches':>10}{'Cover':>8}")
print("-" * 74)
total = [0, 0, 0, 0]
for file, functions in TARGETS.items():
    for name in functions:
        s = files[file]["functions"][name]["summary"]
        counts = [s["covered_lines"], s["num_statements"], s["covered_branches"], s["num_branches"]]
        total = [a + b for a, b in zip(total, counts)]
        print(f"{file:<18}{name:<29}{counts[0]:>4}/{counts[1]:<4}{counts[2]:>5}/{counts[3]:<4}"
              f"{s['percent_covered']:>7.1f}%")
print("-" * 74)
percent = 100 * (total[0] + total[2]) / (total[1] + total[3])
print(f"{'TOTAL':<47}{total[0]:>4}/{total[1]:<4}{total[2]:>5}/{total[3]:<4}{percent:>7.1f}%")
