"use client";

import { RotateCcw } from "lucide-react";
import { Button } from "@/src/components/ui/button";
import { Label } from "@/src/components/ui/label";
import { Skeleton } from "@/src/components/ui/skeleton";
import { Textarea } from "@/src/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/src/components/ui/toggle-group";

const MAX_PROMPT = 2000;

interface PromptSectionProps {
  prompt: string;
  onPromptChange: (value: string) => void;
  loadingSuggestion: boolean;
  /** True when the textarea differs from the latest suggestion */
  edited: boolean;
  onReset: () => void;
  count: number;
  onCountChange: (count: number) => void;
  disabled: boolean;
}

export function PromptSection({
  prompt,
  onPromptChange,
  loadingSuggestion,
  edited,
  onReset,
  count,
  onCountChange,
  disabled,
}: PromptSectionProps) {
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <Label htmlFor="prompt">Prompt</Label>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            colorScheme="neutral"
            onClick={onReset}
            disabled={!edited || loadingSuggestion || disabled}
          >
            <RotateCcw aria-hidden />
            Reset to suggestion
          </Button>
        </div>
        {loadingSuggestion ? (
          <Skeleton className="h-32 w-full" />
        ) : (
          <Textarea
            id="prompt"
            value={prompt}
            onChange={(e) => onPromptChange(e.target.value)}
            maxLength={MAX_PROMPT}
            rows={6}
            disabled={disabled}
            className="min-h-32 resize-y"
            placeholder="Describe the image you want…"
          />
        )}
        <p className="text-xs text-muted-foreground">
          Suggested from this page&apos;s content. Edit it freely before generating.
        </p>
      </div>

      <div className="flex flex-col gap-2">
        <Label>Variants</Label>
        <ToggleGroup
          type="single"
          size="sm"
          value={String(count)}
          onValueChange={(v) => v && onCountChange(Number(v))}
          disabled={disabled}
          aria-label="Number of variants"
          className="w-full rounded-md border border-border p-0.5"
        >
          {[1, 2, 3].map((n) => (
            <ToggleGroupItem key={n} value={String(n)} aria-label={`${n} variant${n > 1 ? "s" : ""}`}>
              {n}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>
    </div>
  );
}
