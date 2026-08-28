"use client";

import { TokenTypeCard } from "@/components/wizard/token-type-card";
import { Skeleton } from "@/components/ui/skeleton";
import { tokenTypeIcon } from "@/lib/token-display";
import type { TokenTypesResponse } from "@/lib/api/types";

/**
 * The type picker, rendered entirely from GET /api/token-types.
 *
 * Nothing about the list is hardcoded — labels, descriptions and the set of
 * types all come from the server, which is the whole point of that endpoint:
 * a type the backend adds appears here with no frontend change, and one it
 * removes stops being offered.
 */
export function StepChooseType({
  catalogue,
  isLoading,
  selected,
  onSelect,
}: {
  catalogue?: TokenTypesResponse;
  isLoading: boolean;
  selected: string | null;
  onSelect: (type: string) => void;
}) {
  if (isLoading) {
    return (
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {Array.from({ length: 6 }).map((_, i) => (
          <Skeleton key={i} className="h-[104px] rounded-lg" />
        ))}
      </div>
    );
  }

  const entries = Object.entries(catalogue?.types ?? {});

  return (
    <div
      role="radiogroup"
      aria-label="Honeytoken type"
      className="grid grid-cols-1 gap-3 sm:grid-cols-2"
    >
      {entries.map(([type, info]) => (
        <TokenTypeCard
          key={type}
          icon={tokenTypeIcon(type)}
          title={info.label}
          description={info.detects}
          vector={info.vector}
          selected={selected === type}
          onSelect={() => onSelect(type)}
        />
      ))}
    </div>
  );
}
