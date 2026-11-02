import { useEffect, useState } from "react";

import { ThemeContext } from "./themeContextValue";

const STORAGE_KEY = "fyp_theme";


export function ThemeProvider({ children }) {

  // There is no theme switch any more, so the app follows the
  // device's light/dark setting. Any choice saved by the old switch
  // is cleared so it can't keep the app stuck in one theme.
  const [theme, setTheme] = useState("system");


  useEffect(() => {

    document.documentElement.removeAttribute("data-theme");

    try {
      localStorage.removeItem(STORAGE_KEY);
    }

    catch {
      // localStorage unavailable - nothing to clear
    }

  }, []);


  return (

    <ThemeContext.Provider value={{ theme, setTheme }}>
      {children}
    </ThemeContext.Provider>

  );

}
