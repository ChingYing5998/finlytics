// Material Symbols icon for each built-in expense and income category,
// shared by every place a category is shown with an icon (any name
// used here must also be listed in index.html's icon_names). A user's
// own custom category falls back to a generic tag icon.
export const CATEGORY_SYMBOLS = {
  Rent: "home",
  Groceries: "shopping_cart",
  Transport: "directions_bus",
  Utilities: "bolt",
  Eating_Out: "restaurant",
  Entertainment: "sports_esports",
  Healthcare: "medical_services",
  Education: "school",
  Insurance: "shield",
  Loan_Repayment: "account_balance",
  Transfer: "swap_horiz",
  Others: "more_horiz",
  Miscellaneous: "more_horiz"
};

export const INCOME_SYMBOLS = {
  Salary: "work",
  "Business / Self-Employment": "storefront",
  "Extra Income": "add_card",
  Gifts: "redeem",
  "Insurance Payout": "shield",
  "Parental Leave": "child_care",
  Other: "more_horiz"
};

export const categorySymbol = (category) =>
  CATEGORY_SYMBOLS[category] || INCOME_SYMBOLS[category] || "sell";

// Income categories share the success green; expense categories use
// their chart colour (grey for ones outside the 8 main categories).
export const isIncomeCategory = (category) => category in INCOME_SYMBOLS;

// "Loan_Repayment" -> "Loan Repayment"
export const categoryLabel = (name) => name.replace(/_/g, " ");

// Savings goals keep the emoji the user picked (stored with the goal);
// these are the line icons shown for them on the dashboard.
const GOAL_SYMBOLS = {
  "🎯": "flag",
  "✈": "flight",
  "🏠": "home",
  "🚗": "directions_car",
  "🎓": "school",
  "💍": "diamond",
  "👶": "child_care",
  "🏥": "medical_services",
  "💻": "laptop",
  "📱": "smartphone",
  "🎉": "celebration",
  "🛡": "shield",
  "🐾": "pets",
  "🏖": "beach_access",
  "🎁": "redeem",
  "📦": "inventory_2"
};

// The emoji variation selector (U+FE0F) is dropped so "✈️" and "✈" match
export const goalSymbol = (emoji) =>
  GOAL_SYMBOLS[(emoji || "").replace(/\uFE0F/g, "")] || "savings";
