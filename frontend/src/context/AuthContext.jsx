import { useEffect, useState } from "react";

import { AuthContext } from "./authContextValue";
import { API_BASE } from "../api";

const STORAGE_KEY = "fyp_current_user";


export function AuthProvider({ children }) {

  const [user, setUser] = useState(() => {

    try {

      const stored = localStorage.getItem(STORAGE_KEY);

      return stored ? JSON.parse(stored) : null;

    }

    catch {

      return null;

    }

  });


  useEffect(() => {

    try {

      if (user) {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(user));
      }

      else {
        localStorage.removeItem(STORAGE_KEY);
      }

    }

    catch {
      // localStorage unavailable - session simply won't persist
    }

  }, [user]);


  // Runs once, only when there's a saved session to check. Confirms
  // the account still actually exists server-side - a session saved
  // before the account was deleted (e.g. by backend/delete_user.py
  // during testing) would otherwise keep rendering logged-in pages
  // for an account that's gone, since nothing else re-checks this.
  // Best-effort: a network hiccup shouldn't log someone out, so this
  // only acts on an explicit "invalid" answer, never on a failed
  // request.
  useEffect(() => {

    if (!user) return;

    let cancelled = false;

    fetch(`${API_BASE}/session/validate?user_id=${user.user_id}`)
      .then((response) => response.json())
      .then((data) => {

        if (!cancelled && data.valid === false) {
          setUser(null);
        }

      })
      .catch(() => {
        // Can't confirm either way right now - leave the session as is.
      });

    return () => { cancelled = true; };

    // Only ever needs to run for the session loaded at startup.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const login = (userData) => setUser(userData);

  const logout = () => setUser(null);


  return (

    <AuthContext.Provider value={{ user, login, logout }}>
      {children}
    </AuthContext.Provider>

  );

}


