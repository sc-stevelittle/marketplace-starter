"use client";

import { Badge } from "@/src/components/ui/badge";
import { Label } from "@/src/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/src/components/ui/select";
import { Input } from "@/src/components/ui/input";
import {
  DESTINATION_LABELS,
  isHubDestination,
} from "@/src/lib/destinations";
import type { DestinationId, HubDestinationInfo } from "@/src/lib/destinations";

const ORDER: DestinationId[] = ["media-library", "sai-dam", "content-hub"];

interface DestinationSectionProps {
  destination: DestinationId;
  onDestinationChange: (id: DestinationId) => void;
  hubInfos: HubDestinationInfo[];
  /** Whether a valid user token is held for the selected hub destination */
  connected: boolean;
  folderPath: string;
  onFolderPathChange: (value: string) => void;
  disabled: boolean;
}

export function DestinationSection({
  destination,
  onDestinationChange,
  hubInfos,
  connected,
  folderPath,
  onFolderPathChange,
  disabled,
}: DestinationSectionProps) {
  const selectedHub = isHubDestination(destination)
    ? hubInfos.find((h) => h.id === destination)
    : undefined;

  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor="destination">Save to</Label>
      <Select
        value={destination}
        onValueChange={(v) => onDestinationChange(v as DestinationId)}
        disabled={disabled}
      >
        <SelectTrigger id="destination" className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {ORDER.map((id) => {
            const hub = hubInfos.find((h) => h.id === id);
            const unavailable = isHubDestination(id) && hub !== undefined && !hub.configured;
            return (
              <SelectItem key={id} value={id} disabled={unavailable}>
                {DESTINATION_LABELS[id]}
                {unavailable ? " (not configured)" : ""}
              </SelectItem>
            );
          })}
        </SelectContent>
      </Select>

      {destination === "media-library" && (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="folder" className="text-xs text-muted-foreground">
            Media Library folder
          </Label>
          <Input
            id="folder"
            value={folderPath}
            onChange={(e) => onFolderPathChange(e.target.value)}
            disabled={disabled}
            className="h-9 font-mono text-xs"
            spellCheck={false}
          />
        </div>
      )}

      {selectedHub?.configured && (
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <Badge colorScheme={connected ? "success" : "neutral"} size="sm">
            {connected ? "Signed in" : "Not signed in"}
          </Badge>
          <span>
            {connected
              ? "Saving as you."
              : `You'll be asked to sign in to ${DESTINATION_LABELS[selectedHub.id]}.`}
          </span>
        </div>
      )}
    </div>
  );
}
