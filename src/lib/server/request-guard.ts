import "server-only";

/**
 * Rejects requests a browser marks as cross-site (CSRF-style abuse of the service
 * credentials). Same-origin calls from this app's iframe pass. Non-browser clients send
 * no Fetch Metadata header and are not blocked: this is a cheap mitigation, not
 * authentication.
 */
export function isSameOriginRequest(req: Request): boolean {
  const site = req.headers.get("sec-fetch-site");
  return site === null || site === "same-origin" || site === "none";
}
