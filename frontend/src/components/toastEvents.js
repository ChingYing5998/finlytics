export const TOAST_EVENT = "finlytics-toast";

// Shows the app-wide pop-up (components/Toast.jsx), e.g. showToast({ tone: "warning", text: "..."
// }).
export function showToast(toast) {
  window.dispatchEvent(new CustomEvent(TOAST_EVENT, { detail: toast }));
}
