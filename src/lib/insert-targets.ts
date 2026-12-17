import type { ClientSDK } from "@sitecore-marketplace-sdk/client";

/**
 * "Insert into page": find Image fields on the current page and its components'
 * datasources, and write a Media Library item into one of them.
 *
 * The SDK doesn't expose which component is selected on the Pages canvas, so the
 * user picks the target component/field in the panel instead.
 */

export interface ImageTarget {
  /** Stable key for selection: `${itemId}|${fieldName}` */
  key: string;
  itemId: string;
  fieldName: string;
  /** Component name, or "Page" for the page item's own fields */
  componentName: string;
  hasValue: boolean;
}

interface PageRef {
  id: string;
  path?: string;
  language: string;
}

interface Source {
  where: { itemId?: string; path?: string; language: string };
  componentName: string;
}

interface GraphqlField {
  name: string;
  value: string | null;
  templateField?: { typeKey?: string | null } | null;
}

interface GraphqlItem {
  itemId: string;
  fields?: { nodes?: Array<GraphqlField | null> | null } | null;
}

const GUID_RE = /^\{?([0-9a-f]{8})-?([0-9a-f]{4})-?([0-9a-f]{4})-?([0-9a-f]{4})-?([0-9a-f]{12})\}?$/i;

/** Normalises any GUID form to Sitecore's `{XXXXXXXX-XXXX-XXXX-XXXX-XXXXXXXXXXXX}`. */
export function toSitecoreId(raw: string): string | null {
  const m = GUID_RE.exec(raw.trim());
  return m ? `{${m.slice(1).join("-").toUpperCase()}}` : null;
}

function resolveDataSource(ds: string, page: PageRef): Source["where"] | null {
  const value = ds.trim();
  const id = toSitecoreId(value);
  if (id) return { itemId: id, language: page.language };
  if (value.startsWith("local:") && page.path) {
    return { path: `${page.path.replace(/\/+$/, "")}${value.slice("local:".length)}`, language: page.language };
  }
  if (value.startsWith("/sitecore/")) return { path: value, language: page.language };
  return null;
}

/** Authoring GraphQL is a mutation; the payload depth differs between SDK builds. */
async function authoringGraphql<T extends Record<string, unknown>>(
  client: ClientSDK,
  contextId: string,
  query: string,
  variables: Record<string, unknown>,
  expectKey: string,
): Promise<T> {
  const res = await client.mutate("xmc.authoring.graphql", {
    params: {
      query: { sitecoreContextId: contextId },
      body: { query, variables },
    },
  });

  let node: unknown = res;
  const errors: Array<{ message?: string }> = [];
  for (let depth = 0; depth < 4 && node && typeof node === "object"; depth++) {
    const obj = node as Record<string, unknown>;
    if (Array.isArray(obj.errors)) errors.push(...(obj.errors as Array<{ message?: string }>));
    if (expectKey in obj) return obj as T;
    node = obj.data;
  }
  if (errors.length) {
    console.warn("[insert] graphql-errors", errors);
    throw new Error(errors[0]?.message || "The Authoring API returned an error.");
  }
  console.warn("[insert] no-data-in-response", res);
  throw new Error("The Authoring API returned no data.");
}

export async function listImageTargets(
  client: ClientSDK,
  contextId: string,
  page: PageRef,
): Promise<ImageTarget[]> {
  const res = await client.query("xmc.agent.pagesGetComponentsOnPage", {
    params: {
      path: { pageId: page.id },
      query: { language: page.language, sitecoreContextId: contextId },
    },
  });
  const components = res.data?.data?.components ?? [];

  const sources: Source[] = [{ where: { itemId: page.id, language: page.language }, componentName: "Page" }];
  const seen = new Set<string>([page.id.toLowerCase()]);
  for (const c of components) {
    if (!c.dataSource) continue;
    const where = resolveDataSource(c.dataSource, page);
    const dedupeKey = (where?.itemId ?? where?.path)?.toLowerCase();
    if (!where || !dedupeKey || seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    sources.push({ where, componentName: c.componentDetails?.displayName || c.componentName });
  }

  const fieldsSelection =
    "itemId(format: B) fields(excludeStandardFields: true) { nodes { name value templateField { typeKey } } }";
  const varDecls = sources.map((_, i) => `$w${i}: ItemQueryInput!`).join(", ");
  const aliases = sources.map((_, i) => `i${i}: item(where: $w${i}) { ${fieldsSelection} }`).join("\n");
  const variables = Object.fromEntries(sources.map((s, i) => [`w${i}`, s.where]));

  const data = await authoringGraphql<Record<string, GraphqlItem | null>>(
    client,
    contextId,
    `query PixelForgeImageFields(${varDecls}) {\n${aliases}\n}`,
    variables,
    "i0",
  );

  const targets: ImageTarget[] = [];
  sources.forEach((source, i) => {
    const item = data[`i${i}`];
    if (!item) return;
    for (const field of item.fields?.nodes ?? []) {
      if (!field || field.templateField?.typeKey?.toLowerCase() !== "image") continue;
      targets.push({
        key: `${item.itemId}|${field.name}`,
        itemId: item.itemId,
        fieldName: field.name,
        componentName: source.componentName,
        hasValue: Boolean(field.value?.trim()),
      });
    }
  });
  return targets;
}

function escapeXmlAttr(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export async function insertImage(
  client: ClientSDK,
  contextId: string,
  target: ImageTarget,
  mediaItemId: string,
  language: string,
  alt: string,
): Promise<void> {
  const mediaId = toSitecoreId(mediaItemId);
  if (!mediaId) throw new Error("The Media Library returned an unexpected item id.");

  const value = `<image mediaid="${mediaId}" alt="${escapeXmlAttr(alt)}" />`;
  await authoringGraphql(
    client,
    contextId,
    `mutation PixelForgeInsert($input: UpdateItemInput!) {
  updateItem(input: $input) { item { itemId } }
}`,
    {
      input: {
        itemId: target.itemId,
        language,
        fields: [{ name: target.fieldName, value }],
      },
    },
    "updateItem",
  );
  await client.mutate("pages.reloadCanvas");
}
