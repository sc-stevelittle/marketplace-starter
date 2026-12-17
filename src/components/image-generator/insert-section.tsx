"use client";

import { ImagePlus, RefreshCw } from "lucide-react";
import { Button } from "@/src/components/ui/button";
import { Label } from "@/src/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/src/components/ui/select";
import { Skeleton } from "@/src/components/ui/skeleton";
import { Spinner } from "@/src/components/ui/spinner";
import type { ImageTarget } from "@/src/lib/insert-targets";

interface InsertSectionProps {
  targets: ImageTarget[];
  loading: boolean;
  error?: string;
  selectedKey: string | null;
  onSelect: (key: string) => void;
  onRefresh: () => void;
  onInsert: () => void;
  inserting: boolean;
  /** No generated image is selected yet */
  noImage: boolean;
  disabled: boolean;
}

export function InsertSection({
  targets,
  loading,
  error,
  selectedKey,
  onSelect,
  onRefresh,
  onInsert,
  inserting,
  noImage,
  disabled,
}: InsertSectionProps) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between">
        <Label htmlFor="insert-target">Insert into component</Label>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          colorScheme="neutral"
          aria-label="Reload components"
          title="Reload components"
          onClick={onRefresh}
          disabled={loading || inserting}
        >
          <RefreshCw aria-hidden className={loading ? "animate-spin" : undefined} />
        </Button>
      </div>

      {loading ? (
        <Skeleton className="h-10 w-full" />
      ) : error ? (
        <p className="text-xs text-destructive">{error}</p>
      ) : targets.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          No image fields found on this page or its components.
        </p>
      ) : (
        <Select
          value={selectedKey ?? undefined}
          onValueChange={onSelect}
          disabled={disabled || inserting}
        >
          <SelectTrigger id="insert-target" className="w-full">
            <SelectValue placeholder="Select an image component" />
          </SelectTrigger>
          <SelectContent>
            {targets.map((t) => (
              <SelectItem key={t.key} value={t.key}>
                {t.componentName} · {t.fieldName}
                {t.hasValue ? "" : " (empty)"}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}

      <Button
        type="button"
        variant="outline"
        className="w-full"
        onClick={onInsert}
        disabled={disabled || inserting || noImage || !selectedKey || loading}
      >
        {inserting ? <Spinner aria-hidden /> : <ImagePlus aria-hidden />}
        {inserting ? "Inserting…" : noImage ? "Select an image to insert" : "Insert"}
      </Button>
      <p className="text-xs text-muted-foreground">
        Adds the image to the Media Library, then sets it on the selected field.
      </p>
    </div>
  );
}
