import { useEffect, useState } from "react";

import { TOAST_EVENT } from "./toastEvents";

// App-wide pop-up message. Anything can show one with
// showToast({ text, tone }) from toastEvents.js - e.g. the overspending alert after an
// expense is saved - and it disappears by itself after a few seconds.

const TONE_ICONS = { danger: "error", warning: "warning", success: "check_circle", accent: "info" };

function Toast() {

  const [toast, setToast] = useState(null);

  useEffect(() => {

    let timer = null;

    const handle = (event) => {
      setToast(event.detail);
      clearTimeout(timer);
      timer = setTimeout(() => setToast(null), 6000);
    };

    window.addEventListener(TOAST_EVENT, handle);

    return () => {
      window.removeEventListener(TOAST_EVENT, handle);
      clearTimeout(timer);
    };

  }, []);

  if (!toast) return null;

  const tone = toast.tone || "accent";

  return (
    <div className={`app-toast app-toast-${tone}`} role="status">
      <span className="material-symbols-outlined" aria-hidden="true">{TONE_ICONS[tone]}</span>
      <span className="app-toast-text">{toast.text}</span>
      <button type="button" className="app-toast-close" onClick={() => setToast(null)} aria-label="Close">
        <span className="material-symbols-outlined" aria-hidden="true">close</span>
      </button>
    </div>
  );

}

export default Toast;
