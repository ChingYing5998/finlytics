// Shown while a page or card is waiting for its data: a spinning circle with a short message, so
// users can see the page is working (the first open can take a few seconds while the server
// starts). size "page" is centred with more space; "card" is small and fits inside a card.
function LoadingSpinner({ text = "Loading...", size = "card" }) {
  return (
    <div className={`loading-spinner loading-spinner-${size}`} role="status" aria-live="polite">
      <span className="loading-spinner-circle" aria-hidden="true" />
      <span className="loading-spinner-text">{text}</span>
    </div>
  );
}

export default LoadingSpinner;
