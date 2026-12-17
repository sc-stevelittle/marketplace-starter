/**
 * Turns the Pages editor context + rendered page HTML into a compact "brief"
 * that the prompt suggester can work from. Browser-only (uses DOMParser).
 */

export interface PageBrief {
  /** Item name / display name from the Pages context */
  name: string;
  path?: string;
  language?: string;
  siteName?: string;
  /** Best human title found (h1 > <title> > display name) */
  title: string;
  description?: string;
  headings: string[];
  excerpt?: string;
  imageAlts: string[];
  /** Where the content came from: full rendered HTML or just the context */
  source: "html" | "context";
}

export interface PageContextInput {
  name?: string;
  displayName?: string;
  path?: string;
  language?: string;
  siteName?: string;
}

const REMOVE_SELECTOR = "script,style,noscript,svg,template,nav,footer,form,iframe";
const MAX_HEADINGS = 8;
const MAX_EXCERPT = 600;

function clean(text: string | null | undefined): string {
  return (text ?? "").replace(/\s+/g, " ").trim();
}

function stripSiteSuffix(title: string): string {
  // "Spring Collection | Acme" -> "Spring Collection"
  return clean(title.split(/\s[|\u2013\u2014-]\s/)[0]);
}

function unique(values: string[]): string[] {
  const seen = new Set<string>();
  return values.filter((v) => {
    const key = v.toLowerCase();
    if (!v || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function buildPageBriefFromContext(ctx: PageContextInput): PageBrief {
  const name = clean(ctx.displayName) || clean(ctx.name) || "Untitled page";
  return {
    name,
    path: ctx.path,
    language: ctx.language,
    siteName: ctx.siteName,
    title: name,
    headings: [],
    imageAlts: [],
    source: "context",
  };
}

export function buildPageBrief(ctx: PageContextInput, html: string): PageBrief {
  const base = buildPageBriefFromContext(ctx);
  const doc = new DOMParser().parseFromString(html, "text/html");

  const docTitle = stripSiteSuffix(doc.title);
  const description = clean(
    doc.querySelector('meta[name="description"]')?.getAttribute("content") ||
      doc.querySelector('meta[property="og:description"]')?.getAttribute("content"),
  );

  const body = doc.body;
  body?.querySelectorAll(REMOVE_SELECTOR).forEach((el) => el.remove());

  const h1 = clean(body?.querySelector("h1")?.textContent);
  const headings = unique(
    Array.from(body?.querySelectorAll("h1,h2,h3") ?? [])
      .map((el) => clean(el.textContent))
      .filter((t) => t.length > 2 && t.length <= 120),
  ).slice(0, MAX_HEADINGS);

  const excerpt = clean(
    Array.from(body?.querySelectorAll("p") ?? [])
      .map((p) => clean(p.textContent))
      .filter((t) => t.length > 40)
      .join(" "),
  ).slice(0, MAX_EXCERPT);

  const imageAlts = unique(
    Array.from(body?.querySelectorAll("img[alt]") ?? [])
      .map((img) => clean(img.getAttribute("alt")))
      .filter((t) => t.length > 3),
  ).slice(0, 5);

  const hasContent = Boolean(h1 || docTitle || description || excerpt || headings.length);

  return {
    ...base,
    title: h1 || docTitle || base.title,
    description: description || undefined,
    headings,
    excerpt: excerpt || undefined,
    imageAlts,
    source: hasContent ? "html" : "context",
  };
}
