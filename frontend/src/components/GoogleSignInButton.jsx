import { useEffect, useRef } from "react";

import { apiRequest } from "../api";

// Public identifier, safe to expose in the built frontend bundle.
const GOOGLE_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID;

// Lets pages hide their "or" divider too when there's no button to divide from, rather than
// showing one with nothing beneath it.
export const isGoogleSignInEnabled = Boolean(GOOGLE_CLIENT_ID);


function GoogleSignInButton({ onSuccess, onError }) {

  const buttonRef = useRef(null);

  useEffect(() => {

    if (!GOOGLE_CLIENT_ID) return undefined;

    let cancelled = false;

    const handleCredentialResponse = async (response) => {

      try {

        const data = await apiRequest("/auth/google", {
          method: "POST",
          body: JSON.stringify({ credential: response.credential })
        });

        onSuccess(data);

      } catch (err) {

        onError(err);

      }

    };

    const renderButton = () => {

      if (cancelled || !window.google || !buttonRef.current) return;

      window.google.accounts.id.initialize({
        client_id: GOOGLE_CLIENT_ID,
        callback: handleCredentialResponse
      });

      // Matches whatever width the surrounding form actually has (e.g. the "Create Account" button
      // next to it) instead of a fixed guess.
      const width = Math.min(buttonRef.current.offsetWidth, 400);

      // "Continue with Google" on both Log In and Sign Up: the same button logs in an existing
      // Google account or creates a new one.
      window.google.accounts.id.renderButton(buttonRef.current, {
        theme: "outline",
        size: "large",
        text: "continue_with",
        width
      });

    };

    // The GIS script tag loads async - it may not be ready the instant this component mounts, so
    // poll briefly until it is.
    if (window.google?.accounts?.id) {

      renderButton();
      return () => { cancelled = true; };

    }

    const interval = setInterval(() => {

      if (window.google?.accounts?.id) {
        clearInterval(interval);
        renderButton();
      }

    }, 100);

    return () => {
      cancelled = true;
      clearInterval(interval);
    };

  }, [onSuccess, onError]);

  if (!GOOGLE_CLIENT_ID) {
    return null;
  }

  return <div ref={buttonRef} className="google-signin-button" />;

}

export default GoogleSignInButton;
