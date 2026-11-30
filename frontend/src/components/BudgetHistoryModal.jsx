import { useEffect, useState } from "react";

import { apiRequest } from "../api";
import LoadingSpinner from "./LoadingSpinner";
// Whole ringgit and short month names (e.g. "Nov 2026"), so all four columns fit on a phone
const formatCurrency = (amount) =>
  `RM${Math.round(Number(amount)).toLocaleString()}`;

const formatShortMonth = (monthStr) => {
  const [year, month] = monthStr.split("-").map(Number);
  return new Date(year, month - 1, 1).toLocaleDateString("en-MY", { month: "short", year: "numeric" });
};

function BudgetHistoryModal({ userId, onClose }) {
  const [history, setHistory] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    apiRequest(`/budgets/history?user_id=${userId}&months=6`)
      .then((data) => setHistory(data.history))
      .catch((err) => setError(err.message));
  }, [userId]);

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-card modal-card-wide" onClick={(event) => event.stopPropagation()}>
        <h3>
          <span className="section-icon-badge section-icon-badge-accent"><span className="material-symbols-outlined" aria-hidden="true">history</span></span>
          Budget History
        </h3>
        <p className="section-description">Your last 6 months of budget vs actual spending.</p>
        {error && <p className="form-error">{error}</p>}

        {!history ? (
          <LoadingSpinner text="Loading budget history..." />
        ) : (
          <div className="table-scroll-wrap">
          <table className="data-table budget-history-table">
            <thead>
              <tr>
                <th>Month</th>
                <th>Budget</th>
                <th>Actual</th>
                <th>Used</th>
              </tr>
            </thead>
            <tbody>
              {history.map((row) => (
                <tr key={row.month}>
                  <td>{formatShortMonth(row.month)}</td>
                  <td>{row.total_budget > 0 ? formatCurrency(row.total_budget) : "—"}</td>
                  <td>{formatCurrency(row.total_actual)}</td>
                  <td>
                    {row.total_budget > 0 ? (
                      <span className={`status-badge ${
                        row.utilisation > 1 ? "badge-unhealthy" : row.utilisation >= 0.8 ? "badge-moderate" : "badge-healthy"
                      }`}>
                        {(row.utilisation * 100).toFixed(1)}%
                      </span>
                    ) : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        )}

        <div className="modal-actions">
          <button type="button" className="predict-button" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

export default BudgetHistoryModal;
