import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";

import { apiRequest } from "../api";
import PasswordField from "../components/PasswordField";


function ResetPassword() {

  const [searchParams] = useSearchParams();
  const token = searchParams.get("token") || "";

  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(false);

  const handleSubmit = async (event) => {

    event.preventDefault();

    setError("");

    if (newPassword !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    setLoading(true);

    try {

      await apiRequest("/reset-password", {
        method: "POST",
        body: JSON.stringify({ token, new_password: newPassword })
      });

      setSuccess(true);

    }

    catch (err) {

      setError(err.message);

    }

    finally {

      setLoading(false);

    }

  };

  if (!token) {

    return (

      <div className="auth-page">

        <section className="card auth-card">

          <h2>
            Invalid Reset Link
          </h2>

          <p className="section-description">
            This password reset link is missing its token. Please
            request a new one.
          </p>

          <p className="auth-switch">
            <Link to="/forgot-password">Request a new link</Link>
          </p>

        </section>

      </div>

    );

  }

  if (success) {

    return (

      <div className="auth-page">

        <section className="card auth-card">

          <h2>
            Password Reset
          </h2>

          <p className="section-description">
            Your password has been changed successfully.
          </p>

          <p className="auth-switch">
            <Link to="/login">Log in with your new password</Link>
          </p>

        </section>

      </div>

    );

  }

  return (

    <div className="auth-page">

      <section className="card auth-card">

        <h2>
          Reset Password
        </h2>

        <p className="section-description">
          Choose a new password for your account.
        </p>

        <form onSubmit={handleSubmit}>

          <PasswordField
            id="new-password"
            label="New Password"
            value={newPassword}
            onChange={(event) => setNewPassword(event.target.value)}
            placeholder="At least 6 characters"
            minLength={6}
            required
          />

          <PasswordField
            id="confirm-password"
            label="Confirm New Password"
            value={confirmPassword}
            onChange={(event) => setConfirmPassword(event.target.value)}
            placeholder="Re-enter your new password"
            minLength={6}
            required
          />

          {error && (
            <p className="form-error">
              {error}
            </p>
          )}

          <button
            type="submit"
            className="predict-button"
            disabled={loading}
          >
            {loading ? "Resetting..." : "Reset Password"}
          </button>

        </form>

        <p className="auth-switch">
          <Link to="/login">Back to log in</Link>
        </p>

      </section>

    </div>

  );

}

export default ResetPassword;
