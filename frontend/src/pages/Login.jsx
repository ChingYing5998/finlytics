import { useEffect, useState } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";

import { apiRequest } from "../api";
import { useAuth } from "../context/useAuth";
import PasswordField from "../components/PasswordField";
import GoogleSignInButton, { isGoogleSignInEnabled } from "../components/GoogleSignInButton";

// Persists an active lockout across a page refresh - the server's
// locked_until is still the real source of truth (checked again on
// every /login call), this just stops a refresh from misleadingly
// showing a fresh, enabled form during an actual active lockout.
const LOCKOUT_STORAGE_KEY = "finlytics.loginLockout";

function readStoredLockout() {

  try {

    const raw = localStorage.getItem(LOCKOUT_STORAGE_KEY);

    if (!raw) return null;

    const parsed = JSON.parse(raw);

    return parsed?.lockedUntil ? parsed : null;

  } catch {

    return null;

  }

}

function writeStoredLockout(email, lockedUntilIso) {

  try {

    localStorage.setItem(
      LOCKOUT_STORAGE_KEY,
      JSON.stringify({ email, lockedUntil: lockedUntilIso })
    );

  } catch {

    // Lockout still works server-side either way - it just won't be
    // restored automatically if the page is refreshed.

  }

}

function clearStoredLockout() {

  try {

    localStorage.removeItem(LOCKOUT_STORAGE_KEY);

  } catch {

    // Nothing to do - worst case a stale entry lingers harmlessly
    // until it reads as expired next time.

  }

}

function formatCountdown(ms) {

  const totalSeconds = Math.max(0, Math.ceil(ms / 1000));

  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;

  return `${minutes}:${String(seconds).padStart(2, "0")}`;

}


function Login() {
  const { user, login } = useAuth();
  const navigate = useNavigate();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [lockedUntilMs, setLockedUntilMs] = useState(null);
  const [now, setNow] = useState(Date.now());
  const [justUnlocked, setJustUnlocked] = useState(false);
  const [emailUnverified, setEmailUnverified] = useState(false);
  const [resendStatus, setResendStatus] = useState("");
  const [resendSecondsLeft, setResendSecondsLeft] = useState(0);

  useEffect(() => {

    const stored = readStoredLockout();

    if (!stored) return;

    const untilMs = Date.parse(stored.lockedUntil);

    if (!Number.isNaN(untilMs) && untilMs > Date.now()) {

      setEmail(stored.email || "");
      setLockedUntilMs(untilMs);

    } else {

      clearStoredLockout();

    }

  }, []);

  useEffect(() => {

    if (lockedUntilMs === null) return undefined;

    const interval = setInterval(() => setNow(Date.now()), 1000);

    return () => clearInterval(interval);

  }, [lockedUntilMs]);

  useEffect(() => {

    if (lockedUntilMs !== null && now >= lockedUntilMs) {

      setLockedUntilMs(null);
      clearStoredLockout();
      setError("");
      setJustUnlocked(true);

    }

  }, [now, lockedUntilMs]);

  useEffect(() => {

    if (resendSecondsLeft <= 0) return undefined;

    const timer = setTimeout(
      () => setResendSecondsLeft((seconds) => seconds - 1),
      1000
    );

    return () => clearTimeout(timer);

  }, [resendSecondsLeft]);

  if (user) {
    return <Navigate to="/dashboard" replace />;
  }

  const isLocked = lockedUntilMs !== null;

  // Shared by the password path and Google Sign-In - a locked manual
  // account refuses both the same way, so both need to react to the
  // same 423 { locked_until } shape and drive the same countdown UI.
  const applyLockoutIfPresent = (err, lockEmail) => {

    if (err.status !== 423 || !err.data?.locked_until) return false;

    const untilMs = Date.parse(err.data.locked_until);

    setLockedUntilMs(untilMs);
    setNow(Date.now());
    writeStoredLockout(lockEmail, err.data.locked_until);

    return true;

  };

  const attemptLogin = async () => {

    setError("");
    setJustUnlocked(false);
    setEmailUnverified(false);
    setResendStatus("");
    setLoading(true);

    try {
      const data = await apiRequest("/login", {
        method: "POST",
        body: JSON.stringify({
          email,
          password
        })
      });

      clearStoredLockout();
      login(data);

      navigate(
        data.onboarding_completed
          ? "/dashboard"
          : "/onboarding"
      );
    } catch (err) {

      applyLockoutIfPresent(err, email);

      if (err.status === 403 && err.data?.email_unverified) {
        setEmailUnverified(true);
      }

      setError(err.message);

    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (event) => {
    event.preventDefault();
    attemptLogin();
  };

  // While this tab is showing "please verify your email" (with the
  // password already typed in), poll for the account becoming
  // verified from another tab/app and automatically finish logging
  // in once it does - so coming back to this tab "just works"
  // instead of needing the password re-entered and Log In clicked
  // again by hand.
  useEffect(() => {

    if (!emailUnverified) return undefined;

    const interval = setInterval(async () => {

      try {

        const data = await apiRequest("/verification-status", {
          method: "POST",
          body: JSON.stringify({ email })
        });

        if (data.verified) {
          clearInterval(interval);
          attemptLogin();
        }

      } catch {
        // Transient network hiccup - just try again on the next tick.
      }

    }, 3000);

    return () => clearInterval(interval);

    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [emailUnverified, email, password]);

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

  const handleGoogleSuccess = (data) => {

    clearStoredLockout();
    login(data);

    navigate(
      data.onboarding_completed
        ? "/dashboard"
        : "/onboarding"
    );

  };

  const handleGoogleError = (err) => {

    // Google Sign-In has no form field of its own to read an email
    // from - the account that's actually locked comes from the
    // backend's verified Google token, not whatever (if anything) is
    // still typed into the password form's email field. Filling the
    // field with it makes the now-disabled form show which account
    // the lockout below actually applies to.
    if (err.status === 423 && err.data?.email) {
      setEmail(err.data.email);
    }

    applyLockoutIfPresent(err, err.data?.email || email);

    setError(err.message);

  };

  return (
    <div className="auth-page">
      <section className="card auth-card">

        <h2>Log In</h2>

        <p className="section-description">
          Log in to view your dashboard and financial analysis.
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
              disabled={isLocked}
              required
            />
          </div>

          <PasswordField
            id="password"
            label="Password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder="Enter your password"
            autoComplete="current-password"
            disabled={isLocked}
            required
          />

          <p className="forgot-password-link">
            <Link to="/forgot-password">
              Forgot password?
            </Link>
          </p>

          {isLocked ? (

            <p className="form-error">
              🔒 Too many failed login attempts. Your account is
              temporarily locked. Please try again in{" "}
              {formatCountdown(lockedUntilMs - now)}.
            </p>

          ) : (

            <>

              {justUnlocked && (
                <p className="form-success">
                  ✅ You can try logging in again.
                </p>
              )}

              {error && (
                <p className="form-error">
                  {error}
                </p>
              )}

              {emailUnverified && (

                resendStatus.startsWith("dev:") ? (

                  <p className="form-success">
                    Email sending isn't set up yet - here's your
                    verification link:{" "}
                    <Link to={resendStatus.slice(4)}>
                      Verify your email
                    </Link>
                  </p>

                ) : resendStatus === "sent" ? (

                  <p className="form-success">
                    If that account needs verifying, a new link has
                    been sent.
                  </p>

                ) : null

              )}

              {emailUnverified && (

                resendSecondsLeft > 0 ? (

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

                )

              )}

            </>

          )}

          <button
            type="submit"
            className="predict-button predict-button--compact"
            disabled={loading || isLocked}
          >
            {loading ? "Logging in..." : "Log In"}
          </button>

        </form>

        {isGoogleSignInEnabled && (

          <>

            <div className="auth-divider">
              <span>or</span>
            </div>

            <div
              className={
                "google-signin-wrapper" +
                (isLocked ? " google-signin-wrapper--disabled" : "")
              }
            >
              <GoogleSignInButton
                onSuccess={handleGoogleSuccess}
                onError={handleGoogleError}
              />
            </div>

          </>

        )}

        <p className="auth-switch">
          Don't have an account?{" "}
          <Link to="/signup">
            Sign up
          </Link>
        </p>

      </section>
    </div>
  );
}

export default Login;
