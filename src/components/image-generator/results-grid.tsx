"use client";

import { Check } from "lucide-react";
import { Badge } from "@/src/components/ui/badge";
import { Skeleton } from "@/src/components/ui/skeleton";
import type { GeneratedImage } from "@/src/lib/destinations";
import { cn } from "@/src/lib/utils";

interface ResultsGridProps {
  images: GeneratedImage[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  generating: boolean;
  /** Number of placeholders to show while generating */
  pending: number;
}

const GRID = "grid grid-cols-2 gap-2 [&>*:last-child:nth-child(odd)]:col-span-2";

export function ResultsGrid({ images, selectedId, onSelect, generating, pending }: ResultsGridProps) {
  if (generating) {
    return (
      <div className={cn(GRID, pending === 1 && "grid-cols-1")} aria-busy="true" aria-label="Generating images">
        {Array.from({ length: pending }, (_, i) => (
          <Skeleton key={i} className="aspect-video w-full rounded-md" />
        ))}
      </div>
    );
  }

  if (images.length === 0) return null;

  return (
    <div className={cn(GRID, images.length === 1 && "grid-cols-1")} role="radiogroup" aria-label="Generated images">
      {images.map((image, index) => {
        const selected = image.id === selectedId;
        return (
          <button
            key={image.id}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={`Variant ${index + 1}${selected ? ", selected" : ""}`}
            onClick={() => onSelect(image.id)}
            className={cn(
              "group relative aspect-video w-full cursor-pointer overflow-hidden rounded-md border bg-muted outline-none transition-all",
              "focus-visible:ring-[3px] focus-visible:ring-primary/50",
              selected ? "border-primary ring-2 ring-primary" : "border-border hover:border-primary/60",
            )}
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- generated data URL, not optimizable */}
            <img
              src={`data:${image.mimeType};base64,${image.b64}`}
              alt={`Generated variant ${index + 1}`}
              className="size-full object-cover"
            />
            {selected && (
              <Badge colorScheme="primary" className="absolute start-2 top-2 shadow-sm">
                <Check aria-hidden />
                Selected
              </Badge>
            )}
          </button>
        );
      })}
    </div>
  );
}
