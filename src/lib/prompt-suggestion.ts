import type { PageBrief } from "@/src/lib/page-brief";

const STYLE =
  "Natural lighting, authentic and modern, shallow depth of field, wide landscape composition.";
const GUARDRAILS = "No text, logos, watermarks or UI elements.";
const MAX_LENGTH = 700;

function sentence(text: string): string {
  const t = text.trim();
  return /[.!?]$/.test(t) ? t : `${t}.`;
}

/**
 * Builds a starting prompt from the page brief. Deterministic and offline on purpose:
 * the Marketplace SDK AI module currently exposes no text-generation skill, so this is
 * the single place to swap in an LLM later (keep the signature).
 */
export function suggestPrompt(brief: PageBrief): string {
  const parts: string[] = [
    `A high-quality editorial photograph to illustrate a web page titled \u201C${brief.title}\u201D.`,
  ];

  if (brief.description) {
    parts.push(sentence(brief.description));
  }

  const themes = brief.headings.filter(
    (h) => h.toLowerCase() !== brief.title.toLowerCase(),
  );
  if (themes.length > 0) {
    parts.push(`Key themes: ${themes.slice(0, 4).join("; ")}.`);
  } else if (!brief.description && brief.excerpt) {
    parts.push(sentence(brief.excerpt.slice(0, 220)));
  }

  parts.push(STYLE, GUARDRAILS);

  const prompt = parts.join(" ");
  if (prompt.length <= MAX_LENGTH) return prompt;

  // Trim the descriptive middle, never the style / guardrails tail.
  const tail = ` ${STYLE} ${GUARDRAILS}`;
  const head = parts.slice(0, -2).join(" ");
  return `${head.slice(0, MAX_LENGTH - tail.length - 1).trimEnd()}\u2026${tail}`;
}
