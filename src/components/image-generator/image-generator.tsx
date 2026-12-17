"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ExternalLink, RefreshCw, Save, Sparkles } from "lucide-react";
import type { PagesContext } from "@sitecore-marketplace-sdk/client";
import { DestinationSection } from "@/src/components/image-generator/destination-section";
import { InsertSection } from "@/src/components/image-generator/insert-section";
import { PromptSection } from "@/src/components/image-generator/prompt-section";
import { ResultsGrid } from "@/src/components/image-generator/results-grid";
import { ThemeSync } from "@/src/components/theme-sync";
import { Alert, AlertDescription, AlertTitle } from "@/src/components/ui/alert";
import { Badge } from "@/src/components/ui/badge";
import { Button } from "@/src/components/ui/button";
import { Separator } from "@/src/components/ui/separator";
import { Skeleton } from "@/src/components/ui/skeleton";
import { Spinner } from "@/src/components/ui/spinner";
import { DESTINATION_LABELS, isHubDestination } from "@/src/lib/destinations";
import type {
  ApiEnvelope,
  DestinationId,
  GeneratedImage,
  HubDestinationInfo,
} from "@/src/lib/destinations";
import { fetchHubDestinations, uploadToHub } from "@/src/lib/hub-client";
import { insertImage, listImageTargets } from "@/src/lib/insert-targets";
import type { ImageTarget } from "@/src/lib/insert-targets";
import { buildPageBrief, buildPageBriefFromContext } from "@/src/lib/page-brief";
import type { PageBrief } from "@/src/lib/page-brief";
import { suggestPrompt } from "@/src/lib/prompt-suggestion";
import {
  fetchPageHtml,
  getSitecoreContextId,
  uploadToMediaLibrary,
} from "@/src/lib/sitecore";
import { slugify } from "@/src/lib/utils";
import { useMarketplaceClient } from "@/src/utils/hooks/useMarketplaceClient";

const DEFAULT_FOLDER = "/sitecore/media library";
const EXT_BY_MIME: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

interface SaveResult {
  title: string;
  detail?: string;
  href?: string;
}

function errorMessage(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback;
}

export function ImageGenerator() {
  const { client, error: sdkError, isInitialized } = useMarketplaceClient();

  // Page + Sitecore context
  const [pagesContext, setPagesContext] = useState<PagesContext>();
  const [contextId, setContextId] = useState<string>();
  const [contextError, setContextError] = useState<string>();
  const [refreshTick, setRefreshTick] = useState(0);

  // Brief + prompt
  const [brief, setBrief] = useState<PageBrief>();
  const [briefLoading, setBriefLoading] = useState(false);
  const [suggestion, setSuggestion] = useState("");
  const [prompt, setPrompt] = useState("");
  const suggestionRef = useRef("");
  const [count, setCount] = useState(2);

  // Generation
  const [images, setImages] = useState<GeneratedImage[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);
  const [pending, setPending] = useState(0);
  const [generateError, setGenerateError] = useState<string>();
  const [generateWarning, setGenerateWarning] = useState<string>();

  // Destination + save
  const [destination, setDestination] = useState<DestinationId>("media-library");
  const [hubInfos, setHubInfos] = useState<HubDestinationInfo[]>([]);
  const [folderPath, setFolderPath] = useState(DEFAULT_FOLDER);
  const [saving, setSaving] = useState(false);
  const [saveResult, setSaveResult] = useState<SaveResult>();
  const [saveError, setSaveError] = useState<string>();

  // Insert into page
  const [targets, setTargets] = useState<ImageTarget[]>([]);
  const [targetsLoading, setTargetsLoading] = useState(false);
  const [targetsError, setTargetsError] = useState<string>();
  const [targetsTick, setTargetsTick] = useState(0);
  const [targetKey, setTargetKey] = useState<string | null>(null);
  const [inserting, setInserting] = useState(false);
  const [insertResult, setInsertResult] = useState<string>();
  const [insertError, setInsertError] = useState<string>();
  /** Generated image id -> Media Library item id, so Save + Insert don't upload twice. */
  const mediaIds = useRef(new Map<string, string>());

  const pageInfo = pagesContext?.pageInfo;
  const pageId = pageInfo?.id;
  const language = pageInfo?.language ?? pagesContext?.siteInfo?.language;
  const siteName = pagesContext?.siteInfo?.name;
  const pageName = pageInfo?.name;
  const pageDisplayName = pageInfo?.displayName;
  const pagePath = pageInfo?.path;

  // 1. Subscribe to the page being edited, resolve the Sitecore context, load destinations.
  useEffect(() => {
    if (!client || !isInitialized) return;
    let cancelled = false;
    let unsubscribe: (() => void) | undefined;

    client
      .query("pages.context", {
        subscribe: true,
        onSuccess: (res) => setPagesContext(res),
      })
      .then((result) => {
        if (cancelled) result.unsubscribe?.();
        else unsubscribe = result.unsubscribe;
      })
      .catch((err) => setContextError(errorMessage(err, "Could not read the page context.")));

    getSitecoreContextId(client)
      .then((id) => !cancelled && setContextId(id))
      .catch((err) => !cancelled && setContextError(errorMessage(err, "Sitecore context unavailable.")));

    fetchHubDestinations()
      .then((infos) => !cancelled && setHubInfos(infos))
      .catch(() => !cancelled && setHubInfos([]));

    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, [client, isInitialized]);

  // 2. (Re)build the page brief and suggestion whenever the page changes or is refreshed.
  useEffect(() => {
    if (!client || !contextId || !pageId || !language) return;
    let cancelled = false;
    setBriefLoading(true);

    const ctx = {
      name: pageName,
      displayName: pageDisplayName,
      path: pagePath,
      language,
      siteName,
    };

    (async () => {
      let next: PageBrief;
      try {
        const html = await fetchPageHtml(client, contextId, pageId, language);
        next = buildPageBrief(ctx, html);
      } catch (err) {
        console.warn("Could not read the page HTML; using page name only.", err);
        next = buildPageBriefFromContext(ctx);
      }
      if (cancelled) return;

      const nextSuggestion = suggestPrompt(next);
      const previous = suggestionRef.current;
      suggestionRef.current = nextSuggestion;
      setBrief(next);
      setSuggestion(nextSuggestion);
      // Only overwrite the prompt if the user hasn't customised it.
      setPrompt((current) => (current === previous ? nextSuggestion : current));
      setBriefLoading(false);
    })();

    return () => {
      cancelled = true;
    };
  }, [client, contextId, pageId, language, pageName, pageDisplayName, pagePath, siteName, refreshTick]);

  // 3. Image fields on the page and its components, refreshed when the layout changes.
  useEffect(() => {
    if (!client || !contextId || !pageId || !language) return;
    let cancelled = false;
    setTargetsLoading(true);
    setTargetsError(undefined);
    listImageTargets(client, contextId, { id: pageId, path: pagePath, language })
      .then((list) => {
        if (cancelled) return;
        setTargets(list);
        setTargetKey((current) =>
          current && list.some((t) => t.key === current) ? current : list.length === 1 ? list[0].key : null,
        );
      })
      .catch((err) => {
        if (cancelled) return;
        console.warn("[insert] could not list image fields", err);
        setTargets([]);
        setTargetsError(errorMessage(err, "Could not read the page's components."));
      })
      .finally(() => !cancelled && setTargetsLoading(false));
    return () => {
      cancelled = true;
    };
  }, [client, contextId, pageId, language, pagePath, targetsTick]);

  useEffect(() => {
    if (!client || !isInitialized || !pageId) return;
    return client.subscribe("pages.content.layoutUpdated", {
      onData: (data) => {
        if (data.itemId === pageId) setTargetsTick((t) => t + 1);
      },
    });
  }, [client, isInitialized, pageId]);

  const generate = useCallback(async () => {
    setGenerating(true);
    setPending(count);
    setImages([]);
    setSelectedId(null);
    setSaveResult(undefined);
    setSaveError(undefined);
    setInsertResult(undefined);
    setInsertError(undefined);
    setGenerateError(undefined);
    setGenerateWarning(undefined);

    try {
      const res = await fetch("/api/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt, count }),
      });
      const envelope = (await res.json()) as ApiEnvelope<{
        images: GeneratedImage[];
        failures: string[];
      }>;
      if (!envelope.ok) {
        setGenerateError(envelope.error.message);
        return;
      }
      const { images: generated, failures } = envelope.data;
      setImages(generated);
      setSelectedId(generated.length === 1 ? generated[0].id : null);
      if (failures.length > 0) {
        setGenerateWarning(
          `${failures.length} of ${count} variants failed (${failures[0]}). You can generate again for more.`,
        );
      }
    } catch {
      setGenerateError("Could not reach the image service. Check your connection and try again.");
    } finally {
      setGenerating(false);
    }
  }, [prompt, count]);

  const selectedImage = images.find((i) => i.id === selectedId);
  const destinationLabel = DESTINATION_LABELS[destination];
  const hubDestination = isHubDestination(destination) ? destination : undefined;

  const mediaFolder = folderPath.trim().replace(/\/+$/, "") || DEFAULT_FOLDER;

  const fileNameFor = (image: GeneratedImage) =>
    `${slugify(brief?.title || "generated-image")}-${image.id.slice(0, 6)}.${EXT_BY_MIME[image.mimeType] ?? "jpg"}`;

  const ensureInMediaLibrary = async (image: GeneratedImage): Promise<string> => {
    const existing = mediaIds.current.get(image.id);
    if (existing) return existing;
    if (!client || !contextId || !siteName || !language) {
      throw new Error("The page context isn't ready yet. Try again in a moment.");
    }
    const { itemId } = await uploadToMediaLibrary(client, contextId, image, fileNameFor(image), {
      folderPath: mediaFolder,
      siteName,
      language,
    });
    mediaIds.current.set(image.id, itemId);
    return itemId;
  };

  const save = async () => {
    if (!selectedImage) return;
    setSaving(true);
    setSaveError(undefined);
    setSaveResult(undefined);

    const fileName = fileNameFor(selectedImage);

    try {
      if (!hubDestination) {
        await ensureInMediaLibrary(selectedImage);
        setSaveResult({ title: "Saved to Media Library", detail: `${mediaFolder}/${fileName}` });
      } else {
        const info = hubInfos.find((h) => h.id === hubDestination);
        if (!info?.configured) throw new Error(`${destinationLabel} is not configured for this app.`);

        const result = await uploadToHub(hubDestination, selectedImage, fileName);
        setSaveResult({
          title: `Saved to ${destinationLabel}`,
          detail: result.assetIdentifier ?? (result.assetId != null ? `Asset ${result.assetId}` : fileName),
          href: result.url ?? undefined,
        });
      }
    } catch (err) {
      setSaveError(errorMessage(err, "Saving failed."));
    } finally {
      setSaving(false);
    }
  };

  const selectedTarget = targets.find((t) => t.key === targetKey);

  const insert = async () => {
    if (!selectedImage || !selectedTarget || !client || !contextId || !language) return;
    setInserting(true);
    setInsertError(undefined);
    setInsertResult(undefined);
    try {
      const mediaItemId = await ensureInMediaLibrary(selectedImage);
      await insertImage(client, contextId, selectedTarget, mediaItemId, language, brief?.title ?? "");
      setInsertResult(`Inserted into ${selectedTarget.componentName} · ${selectedTarget.fieldName}.`);
      setTargets((list) => list.map((t) => (t.key === selectedTarget.key ? { ...t, hasValue: true } : t)));
    } catch (err) {
      setInsertError(errorMessage(err, "Inserting the image failed."));
    } finally {
      setInserting(false);
    }
  };

  const busy = generating || saving || inserting;

  // ---- Render ----------------------------------------------------------------------------

  if (sdkError) {
    return (
      <main className="p-4">
        <ThemeSync />
        <Alert variant="danger">
          <AlertTitle>Couldn&apos;t connect to Sitecore</AlertTitle>
          <AlertDescription>
            Open this app from the Pages editor (page context panel). It can&apos;t run on its
            own in a browser tab.
          </AlertDescription>
        </Alert>
      </main>
    );
  }

  if (!isInitialized) {
    return (
      <main className="flex flex-col gap-4 p-4" aria-busy="true">
        <ThemeSync />
        <Skeleton className="h-6 w-40" />
        <Skeleton className="h-32 w-full" />
        <Skeleton className="h-10 w-full" />
      </main>
    );
  }

  const noPage = !pageId;
  const saveLabel = `Save to ${destinationLabel}`;

  return (
    <main className="mx-auto flex w-full max-w-md flex-col gap-5 p-4">
      <ThemeSync />

      <header className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold">Alternative image</h1>
          <p className="truncate text-sm text-muted-foreground">
            {brief ? brief.title : noPage ? "No page selected" : "Reading page…"}
            {language ? ` · ${language}` : ""}
          </p>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          colorScheme="neutral"
          aria-label="Re-read page content"
          title="Re-read page content"
          onClick={() => setRefreshTick((t) => t + 1)}
          disabled={briefLoading || noPage}
        >
          <RefreshCw aria-hidden className={briefLoading ? "animate-spin" : undefined} />
        </Button>
      </header>

      {contextError && (
        <Alert variant="danger">
          <AlertTitle>Page context unavailable</AlertTitle>
          <AlertDescription>{contextError}</AlertDescription>
        </Alert>
      )}

      {noPage && !contextError && (
        <Alert variant="primary">
          <AlertTitle>Select a page</AlertTitle>
          <AlertDescription>Open a page in the editor to get a prompt suggestion.</AlertDescription>
        </Alert>
      )}

      {brief?.source === "context" && !briefLoading && (
        <Badge colorScheme="warning" className="w-fit">
          Suggestion based on page name only
        </Badge>
      )}

      <PromptSection
        prompt={prompt}
        onPromptChange={setPrompt}
        loadingSuggestion={briefLoading && !noPage}
        edited={prompt !== suggestion}
        onReset={() => setPrompt(suggestion)}
        count={count}
        onCountChange={setCount}
        disabled={busy}
      />

      <Button
        type="button"
        colorScheme="ai"
        size="lg"
        className="w-full"
        onClick={generate}
        disabled={busy || !prompt.trim()}
      >
        {generating ? <Spinner aria-hidden /> : <Sparkles aria-hidden />}
        {generating ? "Generating…" : "Generate"}
      </Button>

      {generateError && (
        <Alert variant="danger">
          <AlertTitle>Generation failed</AlertTitle>
          <AlertDescription>{generateError}</AlertDescription>
        </Alert>
      )}
      {generateWarning && (
        <Alert variant="warning">
          <AlertDescription>{generateWarning}</AlertDescription>
        </Alert>
      )}

      <ResultsGrid
        images={images}
        selectedId={selectedId}
        onSelect={setSelectedId}
        generating={generating}
        pending={pending}
      />

      {images.length > 0 && !generating && (
        <>
          <Separator />
          <InsertSection
            targets={targets}
            loading={targetsLoading}
            error={targetsError}
            selectedKey={targetKey}
            onSelect={(key) => {
              setTargetKey(key);
              setInsertError(undefined);
              setInsertResult(undefined);
            }}
            onRefresh={() => setTargetsTick((t) => t + 1)}
            onInsert={insert}
            inserting={inserting}
            noImage={!selectedImage}
            disabled={saving || generating}
          />
          {insertError && (
            <Alert variant="danger">
              <AlertTitle>Couldn&apos;t insert</AlertTitle>
              <AlertDescription>{insertError}</AlertDescription>
            </Alert>
          )}
          {insertResult && (
            <Alert variant="success">
              <AlertDescription>{insertResult}</AlertDescription>
            </Alert>
          )}

          <Separator />
          <DestinationSection
            destination={destination}
            onDestinationChange={(id) => {
              setDestination(id);
              setSaveError(undefined);
              setSaveResult(undefined);
            }}
            hubInfos={hubInfos}
            folderPath={folderPath}
            onFolderPathChange={setFolderPath}
            disabled={busy}
          />

          <Button
            type="button"
            size="lg"
            className="w-full"
            onClick={save}
            disabled={!selectedImage || busy}
          >
            {saving ? <Spinner aria-hidden /> : <Save aria-hidden />}
            {saving ? "Saving…" : selectedImage ? saveLabel : "Select an image to save"}
          </Button>

          {saveError && (
            <Alert variant="danger">
              <AlertTitle>Couldn&apos;t save</AlertTitle>
              <AlertDescription>{saveError}</AlertDescription>
            </Alert>
          )}
          {saveResult && (
            <Alert variant="success">
              <AlertTitle>{saveResult.title}</AlertTitle>
              <AlertDescription>
                {saveResult.detail && <span className="break-all">{saveResult.detail}</span>}
                {saveResult.href && client && (
                  <Button
                    type="button"
                    variant="link"
                    size="xs"
                    onClick={() => client.navigateToExternalUrl(saveResult.href as string, true)}
                  >
                    Open <ExternalLink aria-hidden />
                  </Button>
                )}
              </AlertDescription>
            </Alert>
          )}
        </>
      )}
    </main>
  );
}
