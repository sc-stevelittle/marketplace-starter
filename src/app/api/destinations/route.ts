import { NextResponse } from "next/server";
import { HUB_DESTINATION_IDS } from "@/src/lib/destinations";
import type { ApiEnvelope, HubDestinationInfo } from "@/src/lib/destinations";
import { getHubInfo } from "@/src/lib/server/contenthub";

export const runtime = "nodejs";

/** Public, non-secret destination info (host, client id, redirect URI) for the sign-in popup. */
export async function GET(req: Request) {
  const destinations = HUB_DESTINATION_IDS.map((id) => getHubInfo(id, req));
  return NextResponse.json<ApiEnvelope<{ destinations: HubDestinationInfo[] }>>({
    ok: true,
    data: { destinations },
  });
}
