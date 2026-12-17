import type {
  ApiEnvelope,
  GeneratedImage,
  HubDestinationId,
  HubDestinationInfo,
} from "@/src/lib/destinations";

/**
 * Browser side of the SitecoreAI DAM / Content Hub destinations.
 * Sign-in is an OAuth authorization-code popup; the code is exchanged on the server
 * and only the user's access token comes back (kept in sessionStorage, never persisted).
 */

export class HubClientError extends Error {
  constructor(
    message: string,
    readonly code: string,
  ) {
    super(message);
  }
}

const TOKEN_KEY = (id: HubDestinationId) => `imagegen:token:${id}`;
const EXPIRY_SKEW_MS = 60_000;

interface StoredToken {
  token: string;
  expiresAt: number;
}

async function callApi<T>(input: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(input, init);
  } catch {
    throw new HubClientError("Network error. Check your connection and try again.", "network");
  }
  let envelope: ApiEnvelope<T>;
  try {
    envelope = (await res.json()) as ApiEnvelope<T>;
  } catch {
    throw new HubClientError(`Unexpected response (HTTP ${res.status}).`, "bad_response");
  }
  if (!envelope.ok) throw new HubClientError(envelope.error.message, envelope.error.code);
  return envelope.data;
}

export async function fetchHubDestinations(): Promise<HubDestinationInfo[]> {
  const data = await callApi<{ destinations: HubDestinationInfo[] }>("/api/destinations");
  return data.destinations;
}

export function getStoredToken(id: HubDestinationId): string | null {
  try {
    const raw = sessionStorage.getItem(TOKEN_KEY(id));
    if (!raw) return null;
    const stored = JSON.parse(raw) as StoredToken;
    if (stored.expiresAt - EXPIRY_SKEW_MS <= Date.now()) {
      sessionStorage.removeItem(TOKEN_KEY(id));
      return null;
    }
    return stored.token;
  } catch {
    return null;
  }
}

export function clearToken(id: HubDestinationId) {
  try {
    sessionStorage.removeItem(TOKEN_KEY(id));
  } catch {
    /* storage unavailable */
  }
}

function storeToken(id: HubDestinationId, token: string, expiresInSec: number) {
  try {
    const value: StoredToken = { token, expiresAt: Date.now() + expiresInSec * 1000 };
    sessionStorage.setItem(TOKEN_KEY(id), JSON.stringify(value));
  } catch {
    /* storage unavailable: token still returned to caller for this session */
  }
}

interface OAuthMessage {
  type: "imagegen:oauth";
  code: string | null;
  state: string | null;
  error: string | null;
}

function waitForCode(popup: Window, state: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      window.removeEventListener("message", onMessage);
      window.clearInterval(poll);
    };
    const onMessage = (event: MessageEvent<OAuthMessage>) => {
      if (event.origin !== window.location.origin) return;
      if (event.source !== popup || event.data?.type !== "imagegen:oauth") return;
      cleanup();
      const { code, state: returned, error } = event.data;
      if (error) return reject(new HubClientError(error, "auth_failed"));
      if (returned !== state || !code) {
        return reject(new HubClientError("Sign-in response did not match the request.", "auth_failed"));
      }
      resolve(code);
    };
    const poll = window.setInterval(() => {
      if (popup.closed) {
        cleanup();
        reject(new HubClientError("Sign-in was cancelled.", "cancelled"));
      }
    }, 500);
    window.addEventListener("message", onMessage);
  });
}

/** Opens the Content Hub sign-in popup and resolves with the user's access token. */
export async function signIn(info: HubDestinationInfo): Promise<string> {
  if (!info.configured || !info.host || !info.clientId) {
    throw new HubClientError(`${info.label} is not configured.`, "not_configured");
  }
  const state = crypto.randomUUID();
  const authorize = new URL("/oauth/authorize", info.host);
  authorize.search = new URLSearchParams({
    client_id: info.clientId,
    redirect_uri: info.redirectUri,
    response_type: "code",
    state,
  }).toString();

  // Open synchronously from the click handler so popup blockers allow it.
  const popup = window.open(authorize.toString(), `imagegen-${info.id}`, "popup,width=520,height=720");
  if (!popup) {
    throw new HubClientError(
      "The sign-in window was blocked. Allow pop-ups for this app and try again.",
      "popup_blocked",
    );
  }

  const code = await waitForCode(popup, state);
  const { accessToken, expiresIn } = await callApi<{ accessToken: string; expiresIn: number }>(
    `/api/destinations/${info.id}/token`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code }),
    },
  );
  storeToken(info.id, accessToken, expiresIn);
  return accessToken;
}

export interface HubUploadResult {
  assetId: string | number | null;
  assetIdentifier: string | null;
  url: string | null;
}

export async function uploadToHub(
  id: HubDestinationId,
  token: string,
  image: GeneratedImage,
  fileName: string,
): Promise<HubUploadResult> {
  try {
    return await callApi<HubUploadResult>(`/api/destinations/${id}/upload`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ fileName, mimeType: image.mimeType, b64: image.b64 }),
    });
  } catch (err) {
    if (err instanceof HubClientError && err.code === "unauthorized") clearToken(id);
    throw err;
  }
}
