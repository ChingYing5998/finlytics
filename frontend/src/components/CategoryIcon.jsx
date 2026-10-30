import { getCategoryMeta } from "./CategoryDonutCard";
import { categorySymbol, isIncomeCategory } from "./categorySymbols";

// Soft tinted square with a line icon in the category's colour - the
// same style as the dashboard summary cards' icon badges.
function CategoryIcon({ category, size = 30 }) {

  const colour = isIncomeCategory(category) ? "var(--success)" : getCategoryMeta(category).color;

  return (
    <span
      className="category-icon"
      style={{ "--category-colour": colour, width: size, height: size }}
      aria-hidden="true"
    >
      <span className="material-symbols-outlined" style={{ fontSize: Math.round(size * 0.6) }}>
        {categorySymbol(category)}
      </span>
    </span>
  );

}

export default CategoryIcon;
