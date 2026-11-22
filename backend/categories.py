# ==========================================================
# categories.py
# Expense / Income Categories
# ==========================================================

from flask import Blueprint, request, jsonify

from database import get_categories, create_category, get_category_by_id, update_category


categories_bp = Blueprint("categories", __name__)

VALID_TYPES = ("Expense", "Income")
VALID_SPENDING_TYPES = ("Essential", "Discretionary")


@categories_bp.route("/categories", methods=["GET"])
def list_categories():

    user_id = request.args.get("user_id", type=int)
    category_type = request.args.get("type")

    if not user_id:
        return jsonify({"error": "user_id is required."}), 400

    if category_type not in VALID_TYPES:
        return jsonify({"error": "type must be 'Expense' or 'Income'."}), 400

    return jsonify({
        "success": True,
        "categories": get_categories(user_id, category_type)
    })


@categories_bp.route("/categories", methods=["POST"])
def add_category():

    data = request.get_json()

    if not data:
        return jsonify({"error": "No category data was provided."}), 400

    try:
        user_id = int(data["user_id"])

    except (KeyError, TypeError, ValueError):
        return jsonify({"error": "user_id is required."}), 400

    category_type = data.get("type")
    name = (data.get("name") or "").strip()
    icon = (data.get("icon") or "📦").strip()

    if category_type not in VALID_TYPES:
        return jsonify({"error": "type must be 'Expense' or 'Income'."}), 400

    if not name:
        return jsonify({"error": "Category name is required."}), 400

    spending_type = None

    if category_type == "Expense":

        spending_type = data.get("spending_type")

        if spending_type not in VALID_SPENDING_TYPES:
            return jsonify({
                "error": "spending_type must be 'Essential' or 'Discretionary'."
            }), 400

    existing = get_categories(user_id, category_type)

    if any(category["name"].lower() == name.lower() for category in existing):
        return jsonify({"error": "A category with this name already exists."}), 409

    category_id = create_category(user_id, category_type, name, icon, spending_type)

    return jsonify({
        "success": True,
        "category_id": category_id,
        "spending_type": spending_type
    })


# ==========================================================
# Edit Category (Spending Type)
# ==========================================================

@categories_bp.route("/categories/<int:category_id>", methods=["PUT"])
def edit_category(category_id):

    data = request.get_json()

    if not data:
        return jsonify({"error": "No category data was provided."}), 400

    try:
        user_id = int(data["user_id"])

    except (KeyError, TypeError, ValueError):
        return jsonify({"error": "user_id is required."}), 400

    spending_type = data.get("spending_type")

    if spending_type not in VALID_SPENDING_TYPES:
        return jsonify({
            "error": "spending_type must be 'Essential' or 'Discretionary'."
        }), 400

    category = get_category_by_id(category_id, user_id)

    if not category or category["type"] != "Expense":
        return jsonify({"error": "Category not found."}), 404

    if not update_category(category_id, user_id, spending_type):
        return jsonify({
            "error": "This category's spending type is fixed because the analysis always groups it the same way."
        }), 400

    return jsonify({"success": True})
