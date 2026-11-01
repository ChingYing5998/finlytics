// Shared rules for the leftover-money reminder (Dashboard card and
// notification bell)

export const todayStr = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
};

// "Keep as Balance" hides the reminder for the rest of the month;
// "Remind Me Tomorrow" hides it until tomorrow.
export const keptKey = (userId, month) => `fyp_leftover_kept_${userId}_${month}`;
export const laterKey = (userId) => `fyp_leftover_later_${userId}`;

const readStorage = (key) => {
  try {
    return localStorage.getItem(key);
  }
  catch {
    return null;
  }
};

export const writeStorage = (key, value) => {
  try {
    localStorage.setItem(key, value);
  }
  catch {
    // Storage unavailable - the reminder just shows again next time
  }
};

// Whether the leftover reminder should show this month (also used for
// the Dashboard's notification bell)
export const leftoverReminderActive = (userId, currentMonth, amount) =>
  amount >= 1 &&
  readStorage(keptKey(userId, currentMonth)) !== "1" &&
  readStorage(laterKey(userId)) !== todayStr();

// Shows the reminder again (the Available Balance card's "Move to a
// savings goal" button, after "Keep it as balance" or "Remind me
// tomorrow")
export const clearLeftoverReminder = (userId, currentMonth) => {
  try {
    localStorage.removeItem(keptKey(userId, currentMonth));
    localStorage.removeItem(laterKey(userId));
  }
  catch {
    // Storage unavailable - nothing was saved to clear
  }
};
