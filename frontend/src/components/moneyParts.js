// The parts of "Where Your Money Goes" (needs, wants, other, saving,
// left over), shared by MoneyBreakdown and Compare Months.

export const MONEY_PARTS = [
  { key: "needs", label: "Needs", className: "money-part-needs" },
  { key: "wants", label: "Wants", className: "money-part-wants" },
  { key: "other", label: "Other", className: "money-part-other" },
  { key: "saving", label: "Saving", className: "money-part-saving" },
  { key: "left", label: "Left over", className: "money-part-left" }
];

export const share = (amount, income) => `${((amount / income) * 100).toFixed(1)}%`;
