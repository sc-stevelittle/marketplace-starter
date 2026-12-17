"use client";

import { useEffect, useState } from "react";

/**
 * OAuth redirect target for the Content Hub / SitecoreAI DAM sign-in popup.
 * Hands the authorization code back to the opener (the extension iframe) and closes.
 * Does not touch the Marketplace SDK, so it works as a plain top-level popup.
 */
export default function OAuthCallbackPage() {
  const [message, setMessage] = useState("Completing sign-in…");

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const payload = {
      type: "imagegen:oauth",
      code: params.get("code"),
      state: params.get("state"),
      error: params.get("error_description") ?? params.get("error"),
    };

    if (!window.opener) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setMessage("Sign-in finished, but the app window was not found. You can close this window.");
      return;
    }
    // Same-origin only: the opener is this app's iframe.
    window.opener.postMessage(payload, window.location.origin);
    window.close();
  }, []);

  return (
    <main className="flex min-h-screen items-center justify-center p-6">
      <p className="text-sm text-muted-foreground">{message}</p>
    </main>
  );
}
