// Purely decorative - the Budgets header's calendar/coins graphic.
// Colors are drawn from the app's own CSS variables (not hard-coded
// hex) so it stays correct in dark mode without a separate asset.
function BudgetsHeroIllustration() {

  return (

    <svg
      className="budgets-hero-illustration-svg"
      viewBox="0 0 220 190"
      aria-hidden="true"
      focusable="false"
    >

      <circle
        cx="150" cy="130" r="48"
        fill="none"
        stroke="var(--accent-border)"
        strokeWidth="16"
        strokeDasharray="170 240"
        strokeLinecap="round"
        transform="rotate(-40 150 130)"
      />

      <path
        d="M32 48 Q20 60 30 74 Q44 80 50 64 Q54 50 40 44 Q34 44 32 48 Z"
        fill="var(--success)"
        opacity="0.75"
      />

      <path
        d="M24 46 L28 55 L24 50 L18 54 L22 46 L14 44 L23 43 L21 35 L26 42 L31 36 L28 45 Z"
        fill="var(--warning)"
      />

      <g>
        <ellipse cx="46" cy="148" rx="26" ry="12" fill="var(--warning)" />
        <ellipse cx="46" cy="140" rx="26" ry="12" fill="var(--warning)" />
        <ellipse cx="46" cy="132" rx="26" ry="12" fill="var(--warning)" />
        <ellipse cx="38" cy="127" rx="9" ry="4" fill="#ffffff" opacity="0.35" />
      </g>

      <rect x="64" y="24" width="10" height="22" rx="5" fill="var(--accent-2)" />
      <rect x="128" y="24" width="10" height="22" rx="5" fill="var(--accent-2)" />

      <rect x="52" y="38" width="100" height="92" rx="16" fill="var(--surface)" stroke="var(--border)" strokeWidth="2" />
      <path d="M52 54 a16 16 0 0 1 16 -16 h68 a16 16 0 0 1 16 16 v10 h-100 Z" fill="var(--accent)" />

      <g fill="var(--border)">
        <rect x="66" y="78" width="12" height="12" rx="3" />
        <rect x="86" y="78" width="12" height="12" rx="3" />
        <rect x="106" y="78" width="12" height="12" rx="3" />
        <rect x="126" y="78" width="12" height="12" rx="3" />
        <rect x="66" y="98" width="12" height="12" rx="3" />
        <rect x="106" y="98" width="12" height="12" rx="3" />
        <rect x="126" y="98" width="12" height="12" rx="3" />
      </g>
      <rect x="86" y="98" width="12" height="12" rx="3" fill="var(--success)" />

    </svg>

  );

}

export default BudgetsHeroIllustration;
