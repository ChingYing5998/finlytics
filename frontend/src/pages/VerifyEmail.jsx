import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";

import { apiRequest } from "../api";


function VerifyEmail() {

  const [searchParams] = useSearchParams();
  const token = searchParams.get("token") || "";

  const [status, setStatus] = useState(token ? "verifying" : "missing");
  const [error, setError] = useState("");

  // The token is single-use, so the request must fire exactly once per token even under React
  // StrictMode's dev-mode double-invocation of effects.
  const requestedTokenRef = useRef(null);

  useEffect(() => {

    if (!token) return;

    if (requestedTokenRef.current === token) return;
    requestedTokenRef.current = token;

    apiRequest("/verify-email", {
      method: "POST",
      body: JSON.stringify({ token })
    })
      .then(() => setStatus("success"))
      .catch((err) => {
        setError(err.message);
        setStatus("error");
      });

  }, [token]);

  if (status === "missing") {

    return (
      <div className="auth-page">
        <section className="card auth-card auth-card--status">

          <div className="status-icon status-icon--error">
            <span className="material-symbols-outlined" aria-hidden="true">warning</span>
          </div>

          <h2>
            Invalid Verification Link
          </h2>

          <p className="section-description">
            This verification link is missing its token. Please
            request a new one from the login page.
          </p>

          <Link to="/login" className="predict-button predict-button--compact secondary-button">
            Back to Log In
          </Link>

        </section>
      </div>
    );

  }

  if (status === "verifying") {

    return (
      <div className="auth-page">
        <section className="card auth-card auth-card--status">

          <div className="status-icon status-icon--pending">
            <span className="material-symbols-outlined" aria-hidden="true">hourglass_top</span>
          </div>

          <h2>
            Verifying Your Email...
          </h2>

          <p className="section-description">
            Please wait a moment.
          </p>

        </section>
      </div>
    );

  }

  if (status === "success") {

    return (
      <div className="auth-page">
        <section className="card auth-card auth-card--status">

          <div className="status-icon status-icon--success">
            <span className="material-symbols-outlined" aria-hidden="true">check_circle</span>
          </div>

          <h2>
            Email Verified
          </h2>

          <p className="section-description">
            Your email has been verified. You can now log in.
          </p>

          <Link to="/login" className="predict-button predict-button--compact">
            Log In
          </Link>

        </section>
      </div>
    );

  }

  return (
    <div className="auth-page">
      <section className="card auth-card auth-card--status">

        <div className="status-icon status-icon--error">
          <span className="material-symbols-outlined" aria-hidden="true">warning</span>
        </div>

        <h2>
          Verification Failed
        </h2>

        <p className="section-description">
          {error || "This verification link is invalid or has expired."}
        </p>

        <Link to="/login" className="predict-button predict-button--compact secondary-button">
          Back to Log In
        </Link>

      </section>
    </div>
  );

}

export default VerifyEmail;
