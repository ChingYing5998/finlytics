import { useEffect, useState } from "react";

import { apiRequest } from "../api";
import { formatMonthLabel } from "../pages/aiAnalysisShared";

const formatCurrency = (amount) =>
  `RM${Number(amount).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;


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

          <p className="section-description">Loading...</p>

        ) : (

          <table className="data-table">

            <thead>
              <tr>
                <th>Month</th>
                <th>Budget</th>
                <th>Actual</th>
                <th>Utilisation</th>
              </tr>
            </thead>

            <tbody>

              {history.map((row) => (

                <tr key={row.month}>
                  <td>{formatMonthLabel(row.month)}</td>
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
