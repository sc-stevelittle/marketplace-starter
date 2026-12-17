import "server-only";
import { randomUUID } from "node:crypto";
import type { GeneratedImage } from "@/src/lib/destinations";

/**
 * FLUX.2-pro via the Black Forest Labs provider route in Microsoft Foundry.
 * Docs: https://learn.microsoft.com/en-us/azure/foundry/foundry-models/how-to/use-foundry-models-flux
 *
 * The route is synchronous and returns the image inline (b64_json). Each variant is
 * a separate request so the result does not depend on `n` support and a single
 * failure doesn't lose the other variants.
 */

export class FluxConfigError extends Error {}

interface FluxConfig {
  url: string;
  apiKey: string;
  model: string;
  width: number;
  height: number;
}

function intEnv(name: string, fallback: number): number {
  const v = Number.parseInt(process.env[name] ?? "", 10);
  return Number.isFinite(v) && v >= 256 && v <= 2048 ? v - (v % 16) : fallback;
}

function getConfig(): FluxConfig {
  const endpoint = process.env.FOUNDRY_ENDPOINT?.trim().replace(/\/+$/, "");
  const apiKey = process.env.FOUNDRY_API_KEY?.trim();
  if (!endpoint || !apiKey) {
    throw new FluxConfigError(
      "Image generation is not configured. Set FOUNDRY_ENDPOINT and FOUNDRY_API_KEY on the server.",
    );
  }
  // FOUNDRY_ENDPOINT may be the resource base URL or the full provider route URL.
  const path = endpoint.includes("/providers/")
    ? ""
    : process.env.FOUNDRY_FLUX_PATH?.trim() || "/providers/blackforestlabs/v1/flux-2-pro";
  const apiVersion = process.env.FOUNDRY_API_VERSION?.trim() || "preview";
  const base = endpoint.split("?")[0];
  return {
    url: `${base}${path && !path.startsWith("/") ? "/" : ""}${path}?api-version=${encodeURIComponent(apiVersion)}`,
    apiKey,
    model: process.env.FOUNDRY_FLUX_MODEL?.trim() || "FLUX.2-pro",
    width: intEnv("FLUX_WIDTH", 1344),
    height: intEnv("FLUX_HEIGHT", 768),
  };
}

const MIME_BY_FORMAT: Record<string, string> = {
  jpeg: "image/jpeg",
  png: "image/png",
};
const OUTPUT_FORMAT = "jpeg";

interface FluxResponse {
  data?: Array<{ b64_json?: string; url?: string }>;
  result?: { sample?: string };
}

async function generateOne(cfg: FluxConfig, prompt: string): Promise<GeneratedImage> {
  const res = await fetch(cfg.url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${cfg.apiKey}`,
    },
    body: JSON.stringify({
      model: cfg.model,
      prompt,
      n: 1,
      width: cfg.width,
      height: cfg.height,
      output_format: OUTPUT_FORMAT,
    }),
    // Generation can take a while; don't hang the route forever.
    signal: AbortSignal.timeout(110_000),
    cache: "no-store",
  });

  if (!res.ok) {
    // Never echo upstream bodies verbatim to the browser; keep status + short reason.
    const text = await res.text().catch(() => "");
    console.error("[flux] upstream error", res.status, text.slice(0, 500));
    throw new Error(
      res.status === 400 && /content|safety|filter/i.test(text)
        ? "The prompt was rejected by the content filter. Try rewording it."
        : `Image service returned ${res.status}.`,
    );
  }

  const json = (await res.json()) as FluxResponse;
  const first = json.data?.[0];
  let b64 = first?.b64_json;

  const remoteUrl = first?.url ?? json.result?.sample;
  if (!b64 && remoteUrl) {
    const img = await fetch(remoteUrl, { cache: "no-store" });
    if (!img.ok) throw new Error("Could not download the generated image.");
    b64 = Buffer.from(await img.arrayBuffer()).toString("base64");
  }
  if (!b64) throw new Error("Image service returned no image data.");

  return { id: randomUUID(), mimeType: MIME_BY_FORMAT[OUTPUT_FORMAT], b64 };
}

export interface GenerateResult {
  images: GeneratedImage[];
  failures: string[];
}

export async function generateImages(
  prompt: string,
  count: number,
): Promise<GenerateResult> {
  const cfg = getConfig();
  const settled = await Promise.allSettled(
    Array.from({ length: count }, () => generateOne(cfg, prompt)),
  );
  const images: GeneratedImage[] = [];
  const failures: string[] = [];
  for (const s of settled) {
    if (s.status === "fulfilled") images.push(s.value);
    else failures.push(s.reason instanceof Error ? s.reason.message : "Generation failed.");
  }
  return { images, failures };
}
