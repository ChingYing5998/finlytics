import { useState } from "react";

import { apiRequest } from "../api";


const formatCurrency = (amount) =>
  `RM${Number(amount).toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  })}`;


// Only ever opened for closing a goal before it's reached its target
// (a reached goal is marked Completed automatically, with nothing to
// settle) - so this always sends status 'Closed' and needs to ask
// what happens to whatever's left in it.
function FinishGoalModal({ userId, goal, otherGoals, onClose, onSaved }) {

  const [resolution, setResolution] = useState("keep");
  const [transferToGoalId, setTransferToGoalId] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const hasMoney = goal.saved_amount > 0;

  const handleSubmit = async (event) => {

    event.preventDefault();

    if (hasMoney && resolution === "transfer" && !transferToGoalId) {
      setError("Please choose a goal to transfer to.");
      return;
    }

    setSaving(true);
    setError("");

    try {

      await apiRequest(`/savings-goals/${goal.goal_id}/finish`, {
        method: "POST",
        body: JSON.stringify({
          user_id: userId,
          status: "Closed",
          resolution: hasMoney ? resolution : "keep",
          transfer_to_goal_id: (hasMoney && resolution === "transfer")
            ? Number(transferToGoalId)
            : undefined
        })
      });

      onSaved();

    }

    catch (err) {

      setError(err.message);

    }

    finally {

      setSaving(false);

    }

  };

  return (

    <div className="modal-overlay" onClick={onClose}>

      <div className="modal-card" onClick={(event) => event.stopPropagation()}>

        <h3>Close the {goal.name} goal?</h3>

        <form onSubmit={handleSubmit}>

          {hasMoney ? (

            <>

              <p className="section-description">
                This goal has a remaining balance of{" "}
                <strong>{formatCurrency(goal.saved_amount)}</strong>. Please
                choose how this balance should be handled:
              </p>

              <div className="goal-finish-options">

                <label className="goal-finish-option">
                  <input
                    type="radio"
                    name="resolution"
                    value="keep"
                    checked={resolution === "keep"}
                    onChange={() => setResolution("keep")}
                  />
                  <span>
                    <strong>Keep as savings</strong> - the balance remains
                    recorded under this goal.
                  </span>
                </label>

                <label className="goal-finish-option">
                  <input
                    type="radio"
                    name="resolution"
                    value="transfer"
                    disabled={otherGoals.length === 0}
                    checked={resolution === "transfer"}
                    onChange={() => setResolution("transfer")}
                  />
                  <span>
                    <strong>Transfer to another goal</strong>
                    {otherGoals.length === 0 && " (no other active goals are available)"}
                  </span>
                </label>

                {resolution === "transfer" && otherGoals.length > 0 && (

                  <select
                    className="goal-finish-transfer-select"
                    value={transferToGoalId}
                    onChange={(event) => setTransferToGoalId(event.target.value)}
                  >
                    <option value="">Choose a goal</option>
                    {otherGoals.map((g) => (
                      <option key={g.goal_id} value={g.goal_id}>
                        {g.name}
                      </option>
                    ))}
                  </select>

                )}

                <label className="goal-finish-option">
                  <input
                    type="radio"
                    name="resolution"
                    value="return"
                    checked={resolution === "return"}
                    onChange={() => setResolution("return")}
                  />
                  <span>
                    <strong>Return to available balance</strong> - the
                    balance is released and added back to your available
                    balance.
                  </span>
                </label>

              </div>

            </>

          ) : (

            <p className="section-description">
              This goal has no saved balance. Once closed, it will no
              longer accept contributions, and its history will remain
              available for your reference.
            </p>

          )}

          {error && <p className="form-error">{error}</p>}

          <div className="modal-actions">

            <button
              type="button"
              className="predict-button secondary-button"
              onClick={onClose}
              disabled={saving}
            >
              Cancel
            </button>

            <button type="submit" className="predict-button" disabled={saving}>
              {saving ? "Saving..." : "Close Goal"}
            </button>

          </div>

        </form>

      </div>

    </div>

  );

}

export default FinishGoalModal;
