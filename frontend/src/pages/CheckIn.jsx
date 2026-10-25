import { useEffect, useState } from "react";
import { Link } from "react-router-dom";

import { apiRequest } from "../api";
import { useAuth } from "../context/useAuth";
import "../App.css";


function formatDay(dateString) {

  const date = new Date(`${dateString}T00:00:00`);

  return date.toLocaleDateString(undefined, {
    day: "2-digit",
    month: "short"
  });

}

function formatFullDate(dateString) {

  const date = new Date(`${dateString}T00:00:00`);

  return date.toLocaleDateString(undefined, {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric"
  });

}

// Date/toISOString converts to UTC, which silently shifts the
// calendar date by a day in any timezone ahead or behind UTC.
const toLocalDateStr = (date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

const todayDateString = () => toLocalDateStr(new Date());


function CheckIn() {

  const { user } = useAuth();

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");


  const load = () => {

    setLoading(true);
    setError("");

    apiRequest(`/checkins?user_id=${user.user_id}&days=14`)
      .then(setData)
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));

  };

  // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch-on-mount loading pattern
  useEffect(load, [user.user_id]);


  const handleCheckIn = async () => {

    setSaving(true);
    setError("");

    try {

      await apiRequest("/checkins", {
        method: "POST",
        body: JSON.stringify({ user_id: user.user_id })
      });

      load();

    }

    catch (err) {

      setError(err.message);

    }

    finally {

      setSaving(false);

    }

  };


  return (

    <section className="card">

      <h2>📅 Today's Check-In</h2>

      <p className="checkin-date">{formatFullDate(todayDateString())}</p>

      {loading ? (

        <p className="section-description">Loading...</p>

      ) : (

        <>

          <p className="section-description">
            Have you recorded today's expenses?
          </p>

          {error && <p className="form-error">{error}</p>}

          {data.today_completed ? (

            <div className="checkin-done-banner">
              ✓ You're all checked in for today. Nice work!
            </div>

          ) : (

            <div className="checkin-actions">

              <button
                type="button"
                className="predict-button"
                onClick={handleCheckIn}
                disabled={saving}
              >
                {saving ? "Saving..." : "✓ Yes, I'm done"}
              </button>

              <Link to="/expenses" className="predict-button secondary-button dashboard-link-button">
                + Record Expenses
              </Link>

            </div>

          )}

          <div className="result-section">

            <h3>Check-In History</h3>

            <div className="checkin-history">

              {Array.from({ length: 14 }).map((_, index) => {

                const targetDate = new Date();
                targetDate.setDate(targetDate.getDate() - index);
                const dateString = toLocalDateStr(targetDate);

                const completed = data.history.some(
                  (row) => row.checkin_date === dateString
                );

                return (

                  <div
                    className={`checkin-day ${completed ? "checkin-day-done" : ""}`}
                    key={dateString}
                    title={dateString}
                  >
                    <span className="checkin-day-label">{formatDay(dateString)}</span>
                    <span className="checkin-day-mark">{completed ? "✓" : "✗"}</span>
                  </div>

                );

              })}

            </div>

          </div>

        </>

      )}

    </section>

  );

}

export default CheckIn;
