import { useEffect, useState } from "react";
import { Link } from "react-router-dom";

import { apiRequest } from "../api";

function ForgotPassword() {
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);
  const [emailUnverified, setEmailUnverified] = useState(false);
  const [resendStatus, setResendStatus] = useState("");
  const [resendSecondsLeft, setResendSecondsLeft] = useState(0);

  useEffect(() => {

    if (resendSecondsLeft <= 0) return undefined;

    const timer = setTimeout(
      () => setResendSecondsLeft((seconds) => seconds - 1),
      1000
    );

    return () => clearTimeout(timer);

  }, [resendSecondsLeft]);

  const handleSubmit = async (event) => {
    event.preventDefault();

    setError("");
    setEmailUnverified(false);
    setResendStatus("");
    setLoading(true);

    try {
      const data = await apiRequest("/forgot-password", {
        method: "POST",
        body: JSON.stringify({
          email
        })
      });

      setResult(data);
    } catch (err) {

      if (err.status === 403 && err.data?.email_unverified) {
        setEmailUnverified(true);
      }

      setError(err.message);

    } finally {
      setLoading(false);
    }
  };

  const handleResendVerification = async () => {

    setResendStatus("sending");

    try {

      const data = await apiRequest("/resend-verification", {
        method: "POST",
        body: JSON.stringify({ email })
      });

      setResendStatus(data.verify_link ? `dev:${data.verify_link}` : "sent");
      setResendSecondsLeft(60);

    } catch (err) {

      if (err.status === 429 && err.data?.retry_after_seconds) {

        setResendStatus("");
        setResendSecondsLeft(err.data.retry_after_seconds);

      } else {

        setResendStatus("sent");

      }

    }

  };

  if (emailUnverified) {
    return (
      <div className="auth-page">
        <section className="card auth-card auth-card--status">

          <div className="status-icon status-icon--error">
            <span className="material-symbols-outlined" aria-hidden="true">warning</span>
          </div>

          <h2>
            Email Not Verified
          </h2>

          <p className="section-description">
            Your email address has not been verified yet. Please
            verify your email address before resetting your password.
          </p>

          {resendStatus.startsWith("dev:") ? (

            <div className="dev-reset-note">

              <p>
                Email sending isn't set up yet, so here's your
                verification link for now:
              </p>

              <Link to={resendStatus.slice(4)}>
                Verify your email
              </Link>

            </div>

          ) : resendStatus === "sent" ? (

            <div className="verification-sent-note form-message-with-icon">
              <span className="material-symbols-outlined message-icon" aria-hidden="true">check_circle</span>
              <span>
                A new verification link has been sent to your email
                address. Please check your inbox and verify your email
                before resetting your password.
              </span>
            </div>

          ) : null}

          {resendSecondsLeft > 0 ? (

            <p className="resend-cooldown-note">
              Resend available in {resendSecondsLeft}s
            </p>

          ) : (

            <button
              type="button"
              className="resend-button"
              disabled={resendStatus === "sending"}
              onClick={handleResendVerification}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <line x1="22" y1="2" x2="11" y2="13" />
                <polygon points="22 2 15 22 11 13 2 9 22 2" />
              </svg>
              {resendStatus === "sending"
                ? "Sending..."
                : "Resend verification email"}
            </button>

          )}

          <p className="auth-switch">
            <Link to="/login">
              Back to log in
            </Link>
          </p>

        </section>
      </div>
    );
  }

  if (result) {
    return (
      <div className="auth-page">
        <section className="card auth-card auth-card--status">

          <div className="status-icon status-icon--pending">
            <span className="material-symbols-outlined" aria-hidden="true">mark_email_unread</span>
          </div>

          <h2>
            Check Your Email
          </h2>

          <p className="section-description">
            {result.message}
          </p>

          <p className="auth-switch">
            <Link to="/login">
              Back to log in
            </Link>
          </p>

        </section>
      </div>
    );
  }

  return (
    <div className="auth-page">
      <section className="card auth-card">

        <h2>
          Forgot Password
        </h2>

        <p className="section-description">
          Enter your email and we'll send you a link to reset
          your password.
        </p>

        <form onSubmit={handleSubmit}>

          <div className="form-group">

            <label htmlFor="email">
              Email
            </label>

            <input
              id="email"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="Enter your email"
              autoComplete="email"
              required
            />

          </div>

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
            {loading ? "Sending..." : "Send Reset Link"}
          </button>

        </form>

        <p className="auth-switch">
          Remembered your password?{" "}
          <Link to="/login">
            Log in
          </Link>
        </p>

      </section>
    </div>
  );
}

export default ForgotPassword;
