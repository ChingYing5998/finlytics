import { useEffect, useState } from "react";
import { NavLink, Navigate, Outlet, useLocation } from "react-router-dom";

import { useAuth } from "../context/useAuth";
import BrandMark from "./BrandMark";
import Toast from "./Toast";


const NAV_ITEMS = [
  { to: "/dashboard", label: "Dashboard" },
  { to: "/expenses", label: "Expenses" },
  { to: "/budgets", label: "Budgets" },
  { to: "/savings-goals", label: "Savings Goals" },
  { to: "/monthly-analysis", label: "Monthly Analysis" },
  { to: "/quick-analysis", label: "Quick Analysis" },
  { to: "/financial-history", label: "Financial History" },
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
  const location = useLocation();

  // Phones / narrow windows: the sidebar slides in from the left (☰ button) instead of squeezing
  // into a scrolling top bar.
  const [menuOpen, setMenuOpen] = useState(false);

  // Close it after moving to another page
  // eslint-disable-next-line react-hooks/set-state-in-effect -- reset on navigation
  useEffect(() => { setMenuOpen(false); }, [location.pathname]);

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  if (!user.onboarding_completed) {
    return <Navigate to="/onboarding" replace />;
  }

  return (

    <div className="app-shell">

      {/* Only shown on narrow screens */}
      <header className="mobile-topbar">
        <button
          type="button"
          className="mobile-menu-button"
          onClick={() => setMenuOpen(true)}
          aria-label="Open menu"
          aria-expanded={menuOpen}
        >
          <span className="material-symbols-outlined" aria-hidden="true">menu</span>
        </button>
        <div className="sidebar-brand">
          <BrandMark />
          <span className="sidebar-brand-name">Finlytics</span>
        </div>
        <span className="sidebar-user-avatar mobile-topbar-avatar">{getInitials(user.name)}</span>
      </header>

      {menuOpen && (
        <div className="sidebar-backdrop" onClick={() => setMenuOpen(false)} aria-hidden="true" />
      )}

      <aside className={`sidebar ${menuOpen ? "sidebar-open" : ""}`}>

        <button
          type="button"
          className="sidebar-close"
          onClick={() => setMenuOpen(false)}
          aria-label="Close menu"
        >
          <span className="material-symbols-outlined" aria-hidden="true">close</span>
        </button>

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

      <Toast />

    </div>

  );

}

export default Layout;
