import { useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";

import { apiRequest } from "../api";
import { useAuth } from "../context/useAuth";
import CurrencyField from "../components/CurrencyField";
import { goalSymbol } from "../components/categorySymbols";
import "../App.css";


const GOALS = [
  { value: "Emergency Fund", icon: "🛟" },
  { value: "Housing", icon: "🏠" },
  { value: "Education", icon: "🎓" },
  { value: "Travel", icon: "✈️" },
  { value: "Family", icon: "👨‍👩‍👧" },
  { value: "General Savings", icon: "💰" }
];

const REMINDER_FREQUENCIES = [
  { value: "daily", label: "Daily" },
  { value: "every_3_days", label: "Every 3 days" },
  { value: "weekly", label: "Weekly" },
  { value: "off", label: "Off" }
];

const WEEKDAYS = [
  "Sunday", "Monday", "Tuesday", "Wednesday",
  "Thursday", "Friday", "Saturday"
];


function Onboarding() {

  const { user, login } = useAuth();
  const navigate = useNavigate();

  // Captured once on mount - flipping user.onboarding_completed locally after finishing this
  // wizard must not redirect away from the "complete" screen it's meant to reveal.
  const [wasAlreadyOnboarded] = useState(user?.onboarding_completed);

  const [step, setStep] = useState(1);

  const [goalTypes, setGoalTypes] = useState([]);
  const [monthlySavingsTarget, setMonthlySavingsTarget] = useState("");
  const [reminderFrequency, setReminderFrequency] = useState("daily");
  const [reminderDay, setReminderDay] = useState("Sunday");
  const [reminderTime, setReminderTime] = useState("20:00");

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  if (wasAlreadyOnboarded) {
    return <Navigate to="/dashboard" replace />;
  }

  const toggleGoal = (goal) => {

    setGoalTypes((current) =>
      current.includes(goal)
        ? current.filter((item) => item !== goal)
        : [...current, goal]
    );

  };

  const handleFinish = async () => {

    setError("");
    setLoading(true);

    try {

      await apiRequest("/onboarding", {
        method: "POST",
        body: JSON.stringify({
          user_id: user.user_id,
          goal_types: goalTypes,
          monthly_savings_target: monthlySavingsTarget
            ? Number(monthlySavingsTarget)
            : null,
          reminder_frequency: reminderFrequency,
          reminder_day: reminderFrequency === "weekly" ? reminderDay : null,
          reminder_time: reminderFrequency !== "off" ? reminderTime : null
        })
      });

      login({ ...user, onboarding_completed: true });

      setStep("complete");

    }

    catch (err) {

      setError(err.message);

    }

    finally {

      setLoading(false);

    }

  };

  return (

    <div className="onboarding-page">

      <div className="onboarding-card">

        {step !== "complete" && (

          <>

            <div className="onboarding-progress">

              {[1, 2].map((dot) => (
                <span
                  key={dot}
                  className={`onboarding-dot ${dot <= step ? "onboarding-dot-active" : ""}`}
                />
              ))}

            </div>

            <p className="onboarding-subtitle">
              Let's personalise your experience. This will only take a minute.
            </p>

          </>

        )}


        {step === 1 && (

          <>

            <h2>What are you working towards?</h2>

            <p className="section-description">
              Select the goals that matter to you.
            </p>

            <div className="onboarding-chip-row">

              {GOALS.map((goal) => (

                <button
                  key={goal.value}
                  type="button"
                  className={`onboarding-chip ${goalTypes.includes(goal.value) ? "onboarding-chip-selected" : ""}`}
                  onClick={() => toggleGoal(goal.value)}
                >
                  <span className="material-symbols-outlined" aria-hidden="true">{goalSymbol(goal.icon)}</span>
                  {goal.value}
                </button>

              ))}

            </div>

            <CurrencyField
              id="monthlySavingsTarget"
              label="What's your monthly savings goal?"
              value={monthlySavingsTarget}
              onChange={(event) => setMonthlySavingsTarget(event.target.value)}
            />

            <p className="form-hint form-hint-with-icon onboarding-savings-hint">
              <span className="material-symbols-outlined" aria-hidden="true">info</span>
              <span>
                It&apos;s split equally between the goals you pick, and each goal starts with a
                12-month target. You can change any goal&apos;s target and date later in Savings Goals.
              </span>
            </p>

            <button
              type="button"
              className="predict-button"
              onClick={() => setStep(2)}
            >
              Continue
            </button>

          </>

        )}


        {step === 2 && (

          <>

            <h2>Would you like reminders to stay on track?</h2>

            <div className="onboarding-options">

              {REMINDER_FREQUENCIES.map((option) => (

                <button
                  key={option.value}
                  type="button"
                  className={`onboarding-option ${reminderFrequency === option.value ? "onboarding-option-selected" : ""}`}
                  onClick={() => setReminderFrequency(option.value)}
                >
                  {option.label}
                </button>

              ))}

            </div>

            {reminderFrequency === "weekly" && (

              <div className="form-group">

                <label htmlFor="reminderDay">Reminder Day</label>

                <select
                  id="reminderDay"
                  value={reminderDay}
                  onChange={(event) => setReminderDay(event.target.value)}
                >

                  {WEEKDAYS.map((day) => (
                    <option key={day} value={day}>{day}</option>
                  ))}

                </select>

              </div>

            )}

            {reminderFrequency !== "off" && (

              <div className="form-group">

                <label htmlFor="reminderTime">Reminder Time</label>

                <input
                  id="reminderTime"
                  type="time"
                  value={reminderTime}
                  onChange={(event) => setReminderTime(event.target.value)}
                />

              </div>

            )}

            {error && <p className="form-error">{error}</p>}

            <div className="onboarding-nav-row">

              <button
                type="button"
                className="predict-button secondary-button"
                onClick={() => setStep(1)}
              >
                Back
              </button>

              <button
                type="button"
                className="predict-button"
                disabled={loading}
                onClick={handleFinish}
              >
                {loading ? "Saving..." : "Get Started"}
              </button>

            </div>

          </>

        )}


        {step === "complete" && (

          <div className="onboarding-complete">

            <div className="onboarding-complete-icon" aria-hidden="true">
              <span className="material-symbols-outlined">check_circle</span>
            </div>

            <h2>You're all set!</h2>

            <p className="section-description">
              Your financial space is ready. Head to your dashboard to
              get started.
            </p>

            <button
              type="button"
              className="predict-button"
              onClick={() => navigate("/dashboard")}
            >
              Go to Dashboard
            </button>

          </div>

        )}

      </div>

    </div>

  );

}

export default Onboarding;
