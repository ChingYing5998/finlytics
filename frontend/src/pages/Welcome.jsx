import { Navigate, Link } from "react-router-dom";

import { useAuth } from "../context/useAuth";
import BrandMark from "../components/BrandMark";
import "../App.css";


function Welcome() {

  const { user } = useAuth();

  if (user) {
    return <Navigate to="/dashboard" replace />;
  }

  return (

    <div className="welcome-page">

      <div className="welcome-card">

        <div className="welcome-icon">
          <BrandMark size={56} />
        </div>

        <h1>
          Finlytics
        </h1>

        <p className="welcome-tagline">
          Manage your spending, build better financial habits, and
          work towards your financial goals — with an AI assistant
          that explains every recommendation it makes.
        </p>

        <div className="welcome-actions">

          <Link to="/signup" className="predict-button">
            Continue with Email
          </Link>

        </div>

        <p className="auth-switch">
          Already have an account? <Link to="/login">Log In</Link>
        </p>

      </div>

    </div>

  );

}

export default Welcome;
