import "server-only";
import type { HubDestinationId, HubDestinationInfo } from "@/src/lib/destinations";
import { DESTINATION_LABELS } from "@/src/lib/destinations";

/**
 * Content Hub based destinations: the SitecoreAI DAM and an external Content Hub.
 * Both speak the same OAuth 2 + Upload API v2.0.
 *
 * - Host, client id and client secret come from server env only.
 * - Auth is the OAuth *client credentials* grant: the server obtains (and caches) a token
 *   for the OAuth client's mapped service user, so uploads are attributed to that service
 *   account rather than the signed-in Pages user. Nothing secret reaches the browser.
 * - The host is never taken from the request.
 */

const ENV_PREFIX: Record<HubDestinationId, string> = {
  "sai-dam": "SAI_DAM",
  "content-hub": "CONTENT_HUB",
};

interface HubConfig {
  host: string;
  clientId: string;
  clientSecret: string;
  uploadConfig: string;
}

function normalizeHost(raw: string | undefined): string | null {
  if (!raw?.trim()) return null;
  try {
    const url = new URL(raw.trim());
    if (url.protocol !== "https:") return null;
    return url.origin;
  } catch {
    return null;
  }
}

export function getHubConfig(id: HubDestinationId): HubConfig | null {
  const p = ENV_PREFIX[id];
  const host = normalizeHost(process.env[`${p}_URL`]);
  const clientId = process.env[`${p}_OAUTH_CLIENT_ID`]?.trim();
  const clientSecret = process.env[`${p}_OAUTH_CLIENT_SECRET`]?.trim();
  if (!host || !clientId || !clientSecret) return null;
  return {
    host,
    clientId,
    clientSecret,
    uploadConfig: process.env[`${p}_UPLOAD_CONFIG`]?.trim() || "AssetUploadConfiguration",
  };
}

export function getHubInfo(id: HubDestinationId): HubDestinationInfo {
  const cfg = getHubConfig(id);
  return {
    id,
    label: DESTINATION_LABELS[id],
    configured: cfg !== null,
    host: cfg?.host ?? null,
  };
}

export class HubError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
  ) {
    super(message);
  }
}

const tokenCache = new Map<HubDestinationId, { token: string; expiresAt: number }>();
const EXPIRY_SKEW_MS = 60_000;

/** Client-credentials access token for the destination, cached until shortly before expiry. */
async function getAccessToken(id: HubDestinationId, cfg: HubConfig, forceRefresh = false): Promise<string> {
  const cached = tokenCache.get(id);
  if (!forceRefresh && cached && cached.expiresAt - EXPIRY_SKEW_MS > Date.now()) return cached.token;

  const res = await fetch(`${cfg.host}/oauth/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "client_credentials",
      client_id: cfg.clientId,
      client_secret: cfg.clientSecret,
    }),
    cache: "no-store",
  });
  if (!res.ok) {
    console.error("[hub] token request failed", id, res.status, (await res.text().catch(() => "")).slice(0, 300));
    throw new HubError(
      `Could not authenticate with ${DESTINATION_LABELS[id]}. Check the OAuth client settings.`,
      502,
      "auth_failed",
    );
  }
  const json = (await res.json()) as { access_token?: string; expires_in?: number };
  if (!json.access_token) throw new HubError("The token response had no access token.", 502, "auth_failed");
  tokenCache.set(id, { token: json.access_token, expiresAt: Date.now() + (json.expires_in ?? 3600) * 1000 });
  return json.access_token;
}

export interface HubUploadResult {
  assetId: string | number | null;
  assetIdentifier: string | null;
  url: string | null;
}

type UploadFile = { name: string; mimeType: string; bytes: Buffer };

export async function uploadAsset(id: HubDestinationId, file: UploadFile): Promise<HubUploadResult> {
  const cfg = getHubConfig(id);
  if (!cfg) throw new HubError(`${DESTINATION_LABELS[id]} is not configured.`, 503, "not_configured");
  try {
    return await runUpload(id, cfg, await getAccessToken(id, cfg), file);
  } catch (err) {
    // A cached token can be revoked/expired early: refresh once and retry.
    if (err instanceof HubError && err.code === "unauthorized") {
      return runUpload(id, cfg, await getAccessToken(id, cfg, true), file);
    }
    throw err;
  }
}

async function runUpload(
  id: HubDestinationId,
  cfg: HubConfig,
  accessToken: string,
  file: UploadFile,
): Promise<HubUploadResult> {
  const auth = { Authorization: `Bearer ${accessToken}` };

  // 1. Request an upload URL
  const create = await fetch(`${cfg.host}/api/v2.0/upload`, {
    method: "POST",
    headers: { ...auth, "Content-Type": "application/json" },
    body: JSON.stringify({
      file_name: file.name,
      file_size: file.bytes.byteLength,
      upload_configuration: { name: cfg.uploadConfig },
      action: { name: "NewAsset" },
    }),
    cache: "no-store",
  });
  await assertOk(create, "request an upload");
  const location = create.headers.get("location");
  if (!location) throw new HubError("The DAM did not return an upload URL.", 502, "upload_failed");

  const uploadUrl = new URL(location, cfg.host);
  if (uploadUrl.origin !== cfg.host) {
    // Never forward the token to a host other than the configured instance.
    throw new HubError("The DAM returned an unexpected upload host.", 502, "upload_failed");
  }
  const session = (await create.json()) as { upload_identifier: string; file_identifier: string };

  // 2. Upload the bytes
  const form = new FormData();
  form.append("file", new Blob([new Uint8Array(file.bytes)], { type: file.mimeType }), file.name);
  const process = await fetch(uploadUrl, { method: "POST", headers: auth, body: form, cache: "no-store" });
  await assertOk(process, "upload the file");

  // 3. Finalize
  const finalize = await fetch(`${cfg.host}/api/v2.0/upload/finalize`, {
    method: "POST",
    headers: { ...auth, "Content-Type": "application/json" },
    body: JSON.stringify(session),
    cache: "no-store",
  });
  await assertOk(finalize, "finalize the upload");
  const done = (await finalize.json()) as {
    success?: boolean;
    message?: string;
    asset_id?: string | number;
    asset_identifier?: string;
  };
  if (done.success === false) {
    throw new HubError(done.message || "The DAM rejected the upload.", 422, "upload_failed");
  }

  const assetId = done.asset_id ?? null;
  return {
    assetId,
    assetIdentifier: done.asset_identifier ?? null,
    // Best-effort deep link; the asset page route can vary by portal configuration.
    url: assetId != null ? `${cfg.host}/en-us/asset/${assetId}` : null,
  };
}

async function assertOk(res: Response, step: string) {
  if (res.ok) return;
  const text = await res.text().catch(() => "");
  console.error("[hub] failed to", step, res.status, text.slice(0, 500));
  if (res.status === 401) {
    throw new HubError("The DAM rejected the service credentials.", 401, "unauthorized");
  }
  if (res.status === 403) {
    throw new HubError(
      "The service account doesn't have permission to upload with this upload configuration.",
      403,
      "forbidden",
    );
  }
  throw new HubError(`Could not ${step} (HTTP ${res.status}).`, 502, "upload_failed");
}
