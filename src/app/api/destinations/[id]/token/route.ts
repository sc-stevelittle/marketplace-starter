import { NextResponse } from "next/server";
import { isHubDestination } from "@/src/lib/destinations";
import type { ApiEnvelope } from "@/src/lib/destinations";
import { HubError, exchangeCode, getRedirectUri } from "@/src/lib/server/contenthub";

export const runtime = "nodejs";

type TokenData = { accessToken: string; expiresIn: number };

function fail(status: number, code: string, message: string) {
  return NextResponse.json<ApiEnvelope<TokenData>>(
    { ok: false, error: { code, message } },
    { status },
  );
}

/** Exchanges the OAuth authorization code for the *signed-in user's* access token. */
export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  if (!isHubDestination(id)) return fail(404, "not_found", "Unknown destination.");

  let code: unknown;
  try {
    ({ code } = (await req.json()) as { code?: unknown });
  } catch {
    return fail(400, "bad_request", "Request body must be JSON.");
  }
  if (typeof code !== "string" || !code || code.length > 4096) {
    return fail(400, "bad_request", "An authorization code is required.");
  }

  try {
    const token = await exchangeCode(id, code, getRedirectUri(req));
    return NextResponse.json<ApiEnvelope<TokenData>>({ ok: true, data: token });
  } catch (err) {
    if (err instanceof HubError) return fail(err.status, err.code, err.message);
    console.error("[token]", err);
    return fail(500, "internal", "Sign-in failed unexpectedly.");
  }
}
