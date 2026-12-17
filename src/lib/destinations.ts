/** Shared (client + server safe) destination definitions. No secrets here. */

export type DestinationId = "media-library" | "sai-dam" | "content-hub";

/** Destinations that go through the Content Hub Upload API with a per-user OAuth token. */
export type HubDestinationId = Exclude<DestinationId, "media-library">;

export const HUB_DESTINATION_IDS: HubDestinationId[] = ["sai-dam", "content-hub"];

export const DESTINATION_LABELS: Record<DestinationId, string> = {
  "media-library": "Media Library",
  "sai-dam": "SitecoreAI DAM",
  "content-hub": "Content Hub",
};

export function isHubDestination(id: string): id is HubDestinationId {
  return (HUB_DESTINATION_IDS as string[]).includes(id);
}

/** Public (non-secret) destination info the browser needs to start sign-in. */
export interface HubDestinationInfo {
  id: HubDestinationId;
  label: string;
  configured: boolean;
  /** Base URL of the Content Hub instance, e.g. https://acme.sitecorecontenthub.cloud */
  host: string | null;
  clientId: string | null;
  redirectUri: string;
}

export interface GeneratedImage {
  id: string;
  mimeType: string;
  /** Base64 payload without the data: prefix */
  b64: string;
}

export interface ApiError {
  code: string;
  message: string;
}

export type ApiEnvelope<T> = { ok: true; data: T } | { ok: false; error: ApiError };
