import type { ClientSDK } from "@sitecore-marketplace-sdk/client";
import type { GeneratedImage } from "@/src/lib/destinations";

/** SDK-backed helpers (Mode A: auth is brokered by the portal, no tokens in our code). */

/** Editing happens against the preview context; fall back to live. */
export async function getSitecoreContextId(client: ClientSDK): Promise<string> {
  const res = await client.query("application.context");
  const access = res.data?.resourceAccess?.[0];
  const contextId = access?.context?.preview ?? access?.context?.live;
  if (!contextId) {
    throw new Error("Sitecore context unavailable. Is the app installed on this environment?");
  }
  return contextId;
}

export async function fetchPageHtml(
  client: ClientSDK,
  contextId: string,
  pageId: string,
  language: string,
): Promise<string> {
  const res = await client.query("xmc.agent.pagesGetPageHtml", {
    params: {
      path: { pageId },
      query: { language, sitecoreContextId: contextId },
    },
  });
  // xmc.* responses nest one level deeper than base queries.
  const html = res.data?.data?.html;
  if (typeof html !== "string") throw new Error("The page HTML was not returned.");
  return html;
}

function base64ToFile(image: GeneratedImage, fileName: string): File {
  const binary = atob(image.b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new File([bytes], fileName, { type: image.mimeType });
}

export interface MediaLibraryTarget {
  /** Folder in the media library, e.g. /sitecore/media library/Project/Acme */
  folderPath: string;
  siteName: string;
  language: string;
}

export interface MediaLibraryResult {
  itemId: string;
  embedUrl: string;
}

export async function uploadToMediaLibrary(
  client: ClientSDK,
  contextId: string,
  image: GeneratedImage,
  fileName: string,
  target: MediaLibraryTarget,
): Promise<MediaLibraryResult> {
  const dot = fileName.lastIndexOf(".");
  const extension = dot >= 0 ? fileName.slice(dot + 1) : "jpg";

  const res = await client.mutate("xmc.agent.assetsUploadAsset", {
    params: {
      query: { sitecoreContextId: contextId },
      body: {
        file: base64ToFile(image, fileName),
        upload_request: JSON.stringify({
          name: fileName,
          itemPath: target.folderPath,
          language: target.language,
          extension,
          siteName: target.siteName,
        }),
      },
    },
  });

  // Mutations unwrap one level (unlike xmc.* queries): res.data is UploadAssetResponse.
  const payload = res.data;
  if (!payload?.success || !payload.mediaItem) {
    throw new Error("The Media Library did not confirm the upload.");
  }
  return { itemId: payload.mediaItem.id, embedUrl: payload.mediaItem.embedUrl };
}
