import { useTheme } from "../context/useTheme";


const OPTIONS = [
  { value: "system", icon: "🖥️", label: "Match system theme" },
  { value: "light", icon: "☀️", label: "Light theme" },
  { value: "dark", icon: "🌙", label: "Dark theme" }
];


function ThemeToggle() {

  const { theme, setTheme } = useTheme();

  return (

    <div className="theme-toggle" role="group" aria-label="Theme">

      {OPTIONS.map((option) => (

        <button
          key={option.value}
          type="button"
          className={`theme-toggle-option ${theme === option.value ? "theme-toggle-option-active" : ""}`}
          onClick={() => setTheme(option.value)}
          aria-label={option.label}
          aria-pressed={theme === option.value}
          title={option.label}
        >
          {option.icon}
        </button>

      ))}

    </div>

  );

}

export default ThemeToggle;
