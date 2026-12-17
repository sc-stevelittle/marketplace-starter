import type {
  ApiEnvelope,
  GeneratedImage,
  HubDestinationId,
  HubDestinationInfo,
} from "@/src/lib/destinations";

/**
 * Browser side of the SitecoreAI DAM / Content Hub destinations.
 * Authentication happens entirely on the server (OAuth client credentials); the browser
 * only sends the image and never sees a token.
 */

export class HubClientError extends Error {
  constructor(
    message: string,
    readonly code: string,
  ) {
    super(message);
  }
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

export interface HubUploadResult {
  assetId: string | number | null;
  assetIdentifier: string | null;
  url: string | null;
}

export async function uploadToHub(
  id: HubDestinationId,
  image: GeneratedImage,
  fileName: string,
): Promise<HubUploadResult> {
  return callApi<HubUploadResult>(`/api/destinations/${id}/upload`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ fileName, mimeType: image.mimeType, b64: image.b64 }),
  });
}
