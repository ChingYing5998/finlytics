import { NavLink, Navigate, Outlet } from "react-router-dom";

import { useAuth } from "../context/useAuth";
import BrandMark from "./BrandMark";
import AIChatButton from "./AIChatButton";
import ThemeToggle from "./ThemeToggle";


const NAV_ITEMS = [
  { to: "/dashboard", label: "Dashboard" },
  { to: "/expenses", label: "Expenses" },
  { to: "/budgets", label: "Budgets" },
  { to: "/savings-goals", label: "Savings Goals" },
  { to: "/ai-analysis", label: "AI Analysis" },
  { to: "/quick-analysis", label: "Quick Analysis" },
  { to: "/financial-history", label: "Financial History" },
  { to: "/how-it-works", label: "How It Works" },
  { to: "/settings", label: "Settings" }
];


function getInitials(name) {

  if (!name) return "?";

  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("");

}


function Layout() {

  const { user, logout } = useAuth();

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  if (!user.onboarding_completed) {
    return <Navigate to="/onboarding" replace />;
  }

  return (

    <div className="app-shell">

      <aside className="sidebar">

        <div className="sidebar-brand">
          <BrandMark />
          <span className="sidebar-brand-name">Finlytics</span>
        </div>

        <nav className="sidebar-nav">

          {NAV_ITEMS.map((item) => (

            <NavLink to={item.to} key={item.to}>
              {item.label}
            </NavLink>

          ))}

        </nav>

        <ThemeToggle />

        <div className="sidebar-user">

          <span className="sidebar-user-avatar">
            {getInitials(user.name)}
          </span>

          <div className="sidebar-user-info">
            <div className="sidebar-user-name">{user.name}</div>
            <div className="sidebar-user-email">{user.email}</div>
          </div>

          <button
            type="button"
            className="sidebar-logout"
            onClick={logout}
            aria-label="Log out"
            title="Log out"
          >
            ⏻
          </button>

        </div>

      </aside>

      <main className="app-main">
        <Outlet />
      </main>

      <AIChatButton />

    </div>

  );

}

export default Layout;
