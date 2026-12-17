import { NextResponse } from "next/server";
import { isHubDestination } from "@/src/lib/destinations";
import type { ApiEnvelope } from "@/src/lib/destinations";
import { HubError, uploadAsset } from "@/src/lib/server/contenthub";
import type { HubUploadResult } from "@/src/lib/server/contenthub";

export const runtime = "nodejs";
export const maxDuration = 60;

const ALLOWED_MIME = new Set(["image/jpeg", "image/png", "image/webp"]);
const EXT_BY_MIME: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};
const MAX_BYTES = 15 * 1024 * 1024;

function fail(status: number, code: string, message: string) {
  return NextResponse.json<ApiEnvelope<HubUploadResult>>(
    { ok: false, error: { code, message } },
    { status },
  );
}

function safeName(raw: string, mimeType: string): string {
  const ext = EXT_BY_MIME[mimeType];
  const base =
    raw
      .replace(/\.[a-z0-9]{2,5}$/i, "")
      .replace(/[^\w\- ]+/g, "")
      .trim()
      .slice(0, 80) || "generated-image";
  return `${base}.${ext}`;
}

/**
 * Uploads one generated image to the DAM *as the signed-in user*. The user's access
 * token is only forwarded to the host configured on the server and is never stored.
 */
export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  if (!isHubDestination(id)) return fail(404, "not_found", "Unknown destination.");

  const auth = req.headers.get("authorization") ?? "";
  const token = /^Bearer\s+(\S+)$/i.exec(auth)?.[1];
  if (!token) return fail(401, "unauthorized", "Sign in to the destination first.");

  let body: { fileName?: unknown; mimeType?: unknown; b64?: unknown };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return fail(400, "bad_request", "Request body must be JSON.");
  }
  const { fileName, mimeType, b64 } = body;
  if (typeof b64 !== "string" || typeof mimeType !== "string" || !ALLOWED_MIME.has(mimeType)) {
    return fail(400, "bad_request", "A JPEG, PNG or WebP image is required.");
  }
  const bytes = Buffer.from(b64, "base64");
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_BYTES) {
    return fail(400, "bad_request", "The image is empty or larger than 15 MB.");
  }

  try {
    const result = await uploadAsset(id, token, {
      name: safeName(typeof fileName === "string" ? fileName : "", mimeType),
      mimeType,
      bytes,
    });
    return NextResponse.json<ApiEnvelope<HubUploadResult>>({ ok: true, data: result });
  } catch (err) {
    if (err instanceof HubError) return fail(err.status, err.code, err.message);
    console.error("[upload]", err);
    return fail(500, "internal", "Upload failed unexpectedly.");
  }
}
