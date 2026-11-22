import { useState } from "react";

import { apiRequest } from "../api";
import PasswordField from "./PasswordField";


// For a user who's already logged in and knows their current password.
function ChangePasswordModal({ userId, onClose }) {

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);

  const handleSubmit = async (event) => {

    event.preventDefault();

    setError("");

    if (newPassword !== confirmPassword) {
      setError("New passwords do not match.");
      return;
    }

    setSaving(true);

    try {

      await apiRequest("/change-password", {
        method: "PUT",
        body: JSON.stringify({
          user_id: userId,
          current_password: currentPassword,
          new_password: newPassword
        })
      });

      setSuccess(true);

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

        <h3 className="form-message-with-icon"><span className="material-symbols-outlined message-icon" aria-hidden="true">lock</span><span>Change Password</span></h3>

        {success ? (

          <>

            <p className="checkin-done-banner">
              <span className="material-symbols-outlined inline-icon inline-icon-inherit" aria-hidden="true">check_circle</span> Your password has been changed successfully.
            </p>

            <div className="modal-actions">

              <button
                type="button"
                className="predict-button"
                onClick={onClose}
              >
                Done
              </button>

            </div>

          </>

        ) : (

          <form onSubmit={handleSubmit}>

            <PasswordField
              id="currentPassword"
              label="Current Password"
              value={currentPassword}
              onChange={(event) => setCurrentPassword(event.target.value)}
              autoComplete="current-password"
              required
              disabled={saving}
              showClear={false}
            />

            <PasswordField
              id="newPassword"
              label="New Password"
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
              placeholder="At least 6 characters"
              minLength={6}
              autoComplete="new-password"
              required
              disabled={saving}
              showClear={false}
            />

            <PasswordField
              id="confirmNewPassword"
              label="Confirm New Password"
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              placeholder="Re-enter your new password"
              minLength={6}
              autoComplete="new-password"
              required
              disabled={saving}
              showClear={false}
            />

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

              <button
                type="submit"
                className="predict-button"
                disabled={saving}
              >
                {saving ? "Changing..." : "Change Password"}
              </button>

            </div>

          </form>

        )}

      </div>

    </div>

  );

}

export default ChangePasswordModal;
