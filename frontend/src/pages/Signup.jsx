import { useEffect, useState } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";

import { apiRequest } from "../api";
import { useAuth } from "../context/useAuth";
import PasswordField from "../components/PasswordField";
import GoogleSignInButton, { isGoogleSignInEnabled } from "../components/GoogleSignInButton";

function Signup() {
  const { user, login } = useAuth();
  const navigate = useNavigate();

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [agreeTerms, setAgreeTerms] = useState(false);

  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);
  const [justVerified, setJustVerified] = useState(false);

  // While this tab is sitting on "Check Your Email", poll for the account becoming verified (from
  // clicking the link in whatever other tab/app the email opened in) so this tab updates itself
  // instead of the user having to remember to switch back to it.
  useEffect(() => {

    if (!result) return undefined;

    const interval = setInterval(async () => {

      try {

        const data = await apiRequest("/verification-status", {
          method: "POST",
          body: JSON.stringify({ email })
        });

        if (data.verified) {
          clearInterval(interval);
          setJustVerified(true);
        }

      } catch {
        // Transient network hiccup - just try again on the next tick.
      }

    }, 3000);

    return () => clearInterval(interval);

  }, [result, email]);

  useEffect(() => {

    if (!justVerified) return undefined;

    const timeout = setTimeout(() => navigate("/login"), 1800);

    return () => clearTimeout(timeout);

  }, [justVerified, navigate]);

  if (user) {
    return <Navigate to="/dashboard" replace />;
  }

  const handleSubmit = async (event) => {
    event.preventDefault();

    setError("");

    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    if (!agreeTerms) {
      setError("Please agree to the Terms & Privacy Policy.");
      return;
    }

    setLoading(true);

    try {
      const data = await apiRequest("/register", {
        method: "POST",
        body: JSON.stringify({
          name,
          email,
          password
        })
      });

      setResult(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleSuccess = (data) => {
    login(data);

    navigate(
      data.onboarding_completed
        ? "/dashboard"
        : "/onboarding"
    );
  };

  const handleGoogleError = (err) => {
    setError(err.message);
  };

  if (result) {
    return (
      <div className="auth-page">
        <section className="card auth-card auth-card--status">

          {justVerified ? (

            <>

              <div className="status-icon status-icon--success">
                <span className="material-symbols-outlined" aria-hidden="true">check_circle</span>
              </div>

              <h2>
                Email Verified
              </h2>

              <p className="section-description">
                Your email has been verified. Taking you to log in...
              </p>

            </>

          ) : (

            <>

              <div className="status-icon status-icon--pending">
                <span className="material-symbols-outlined" aria-hidden="true">mark_email_unread</span>
              </div>

              <h2>
                Check Your Email
              </h2>

              <p className="section-description">
                {result.message}
              </p>

              <p className="section-description">
                This page will update on its own once you've clicked
                the link, so there's no need to come back and refresh.
              </p>

              {result.verify_link && (
                <div className="dev-reset-note">

                  <p>
                    Email sending isn't set up yet, so here's your
                    verification link for now:
                  </p>

                  <Link to={result.verify_link}>
                    Verify your email
                  </Link>

                </div>
              )}

            </>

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

  return (
    <div className="auth-page">
      <section className="card auth-card">

        <h2>Create Your Account</h2>

        <p className="section-description">
          Sign up to start tracking your finances and get
          Smart spending insights.
        </p>

        <form onSubmit={handleSubmit}>

          <div className="form-group">
            <label htmlFor="name">
              Full Name
            </label>

            <input
              id="name"
              type="text"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Enter your full name"
              autoComplete="name"
              required
            />
          </div>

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

          <PasswordField
            id="password"
            label="Password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder="At least 6 characters"
            minLength={6}
            autoComplete="new-password"
            required
          />

          <PasswordField
            id="confirm-password"
            label="Confirm Password"
            value={confirmPassword}
            onChange={(event) =>
              setConfirmPassword(event.target.value)
            }
            placeholder="Re-enter your password"
            minLength={6}
            autoComplete="new-password"
            required
          />

          <label className="terms-checkbox">
            <input
              type="checkbox"
              checked={agreeTerms}
              onChange={(event) =>
                setAgreeTerms(event.target.checked)
              }
            />

            <span>
              I agree to the{" "}
              <Link to="/terms">
                Terms
              </Link>{" "}
              and{" "}
              <Link to="/privacy">
                Privacy Policy
              </Link>
              .
            </span>
          </label>

          {error && (
            <p className="form-error">
              {error}
            </p>
          )}

          <button
            type="submit"
            className="predict-button predict-button--compact"
            disabled={loading}
          >
            {loading
              ? "Creating account..."
              : "Create Account"}
          </button>

        </form>

        {isGoogleSignInEnabled && (

          <>

            <div className="auth-divider">
              <span>or</span>
            </div>

            <div className="google-signin-wrapper">
              <GoogleSignInButton
                onSuccess={handleGoogleSuccess}
                onError={handleGoogleError}
              />
            </div>

          </>

        )}

        <p className="auth-switch">
          Already have an account?{" "}
          <Link to="/login">
            Log in
          </Link>
        </p>

      </section>
    </div>
  );
}

export default Signup;