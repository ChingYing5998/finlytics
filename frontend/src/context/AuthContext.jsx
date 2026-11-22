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


  // Runs once, only when there's a saved session to check.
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


