import { NextResponse } from "next/server";
import type { ApiEnvelope, GeneratedImage } from "@/src/lib/destinations";
import { isSameOriginRequest } from "@/src/lib/server/request-guard";
import { FluxConfigError, generateImages } from "@/src/lib/server/flux";

export const runtime = "nodejs";
export const maxDuration = 120;

const MAX_PROMPT_LENGTH = 2000;
const MAX_VARIANTS = 3;

interface GenerateData {
  images: GeneratedImage[];
  failures: string[];
}

function fail(status: number, code: string, message: string) {
  return NextResponse.json<ApiEnvelope<GenerateData>>(
    { ok: false, error: { code, message } },
    { status },
  );
}

export async function POST(req: Request) {
  if (!isSameOriginRequest(req)) return fail(403, "forbidden", "Cross-site requests are not allowed.");
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return fail(400, "bad_request", "Request body must be JSON.");
  }

  const { prompt, count } = (body ?? {}) as { prompt?: unknown; count?: unknown };
  if (typeof prompt !== "string" || !prompt.trim()) {
    return fail(400, "bad_request", "A prompt is required.");
  }
  if (prompt.length > MAX_PROMPT_LENGTH) {
    return fail(400, "bad_request", `Prompt must be ${MAX_PROMPT_LENGTH} characters or fewer.`);
  }
  const n = Number(count);
  if (!Number.isInteger(n) || n < 1 || n > MAX_VARIANTS) {
    return fail(400, "bad_request", `Variants must be between 1 and ${MAX_VARIANTS}.`);
  }

  try {
    const { images, failures } = await generateImages(prompt.trim(), n);
    if (images.length === 0) {
      return fail(502, "generation_failed", failures[0] ?? "Image generation failed.");
    }
    return NextResponse.json<ApiEnvelope<GenerateData>>({
      ok: true,
      data: { images, failures },
    });
  } catch (err) {
    if (err instanceof FluxConfigError) {
      return fail(503, "not_configured", err.message);
    }
    console.error("[generate]", err);
    return fail(500, "internal", "Image generation failed unexpectedly.");
  }
}
