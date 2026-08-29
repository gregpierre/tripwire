"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ShieldOff, ShieldPlus, TriangleAlert } from "lucide-react";

import { Button, buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/shared/empty-state";
import { TokenGridSkeleton } from "@/components/shared/loading-skeletons";
import { TokenCard } from "@/components/dashboard/token-card";
import { TokenFilters, type TokenFiltersState } from "@/components/dashboard/token-filters";
import { useTokens, useTokenTypes } from "@/hooks/use-tokens";

const DEFAULT_FILTERS: TokenFiltersState = { status: "all", type: "all", search: "" };

export function TokenList() {
  const [filters, setFilters] = useState<TokenFiltersState>(DEFAULT_FILTERS);

  // GET /api/tokens takes only `limit` — there is no server-side status, type
  // or search filter — so filtering happens here over the fetched page.
  const { data, isLoading, isError, refetch } = useTokens({ limit: 200 });
  const { data: catalogue } = useTokenTypes();

  const tokens = useMemo(() => {
    let result = data?.tokens ?? [];
    if (filters.status !== "all") result = result.filter((t) => t.status === filters.status);
    if (filters.type !== "all") result = result.filter((t) => t.type === filters.type);
    if (filters.search) {
      const needle = filters.search.toLowerCase();
      result = result.filter(
        (t) =>
          t.name.toLowerCase().includes(needle) ||
          t.placement.toLowerCase().includes(needle),
      );
    }
    return result;
  }, [data, filters]);

  const filtersActive =
    filters.status !== "all" || filters.type !== "all" || filters.search !== "";

  return (
    <div className="flex flex-col gap-4">
      <TokenFilters value={filters} onChange={setFilters} catalogue={catalogue} />

      {isLoading && <TokenGridSkeleton />}

      {isError && (
        <EmptyState
          icon={TriangleAlert}
          tone="alert"
          title="Couldn't load your honeytokens"
          description="The request failed before it reached your token list. Your tokens are unaffected — this is a display problem, not a detection one."
          action={
            <Button variant="outline" size="sm" onClick={() => refetch()}>
              Try again
            </Button>
          }
        />
      )}

      {!isLoading && !isError && tokens.length === 0 && (
        <EmptyState
          icon={filtersActive ? ShieldOff : ShieldPlus}
          title={
            filtersActive ? "No tokens match these filters" : "No honeytokens deployed yet"
          }
          description={
            filtersActive
              ? "Nothing matches this combination of status, type, and search."
              : "A honeytoken is a fake credential, file, or endpoint planted where an attacker would look. Nothing legitimate touches it, so anything that does is worth knowing about."
          }
          footnote={
            filtersActive
              ? undefined
              : "Start with a decoy file on a shared drive — it needs no cloud setup and catches the rummaging stage."
          }
          action={
            filtersActive ? (
              <Button variant="outline" size="sm" onClick={() => setFilters(DEFAULT_FILTERS)}>
                Clear filters
              </Button>
            ) : (
              <Link href="/deploy" className={buttonVariants({ size: "sm" })}>
                Deploy a honeytoken
              </Link>
            )
          }
        />
      )}

      {!isLoading && !isError && tokens.length > 0 && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {tokens.map((token, i) => (
            <TokenCard
              key={token.token_id}
              token={token}
              catalogue={catalogue}
              index={i}
            />
          ))}
        </div>
      )}
    </div>
  );
}
