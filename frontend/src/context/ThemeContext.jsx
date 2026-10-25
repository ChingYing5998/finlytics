import { useEffect, useState } from "react";

import { ThemeContext } from "./themeContextValue";

const STORAGE_KEY = "fyp_theme";
const VALID_THEMES = ["system", "light", "dark"];


export function ThemeProvider({ children }) {

  const [theme, setTheme] = useState(() => {

    try {

      const stored = localStorage.getItem(STORAGE_KEY);

      return VALID_THEMES.includes(stored) ? stored : "system";

    }

    catch {

      return "system";

    }

  });


  useEffect(() => {

    if (theme === "system") {
      document.documentElement.removeAttribute("data-theme");
    }

    else {
      document.documentElement.setAttribute("data-theme", theme);
    }

    try {
      localStorage.setItem(STORAGE_KEY, theme);
    }

    catch {
      // localStorage unavailable - the choice simply won't persist
    }

  }, [theme]);


  return (

    <ThemeContext.Provider value={{ theme, setTheme }}>
      {children}
    </ThemeContext.Provider>

  );

}
