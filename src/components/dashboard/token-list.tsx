"use client";

import Link from "next/link";
import { useState } from "react";
import { ShieldOff, ShieldPlus, TriangleAlert } from "lucide-react";

import { Button, buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/shared/empty-state";
import { TokenCard } from "@/components/dashboard/token-card";
import { TokenFilters, type TokenFiltersState } from "@/components/dashboard/token-filters";
import { useTokens } from "@/hooks/use-tokens";

const DEFAULT_FILTERS: TokenFiltersState = { status: "all", type: "all", search: "" };

export function TokenList() {
  const [filters, setFilters] = useState<TokenFiltersState>(DEFAULT_FILTERS);

  const { data, isLoading, isError, refetch } = useTokens({
    status: filters.status === "all" ? undefined : filters.status,
    type: filters.type === "all" ? undefined : filters.type,
    search: filters.search || undefined,
    pageSize: 50,
  });

  const filtersActive =
    filters.status !== "all" || filters.type !== "all" || filters.search !== "";

  return (
    <div className="flex flex-col gap-4">
      <TokenFilters value={filters} onChange={setFilters} />

      {isLoading && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-[188px] rounded-xl" />
          ))}
        </div>
      )}

      {isError && (
        <EmptyState
          icon={TriangleAlert}
          title="Couldn't load your honeytokens"
          description="Something went wrong fetching your tokens."
          action={
            <Button variant="outline" size="sm" onClick={() => refetch()}>
              Try again
            </Button>
          }
        />
      )}

      {!isLoading && !isError && data && data.tokens.length === 0 && (
        <EmptyState
          icon={filtersActive ? ShieldOff : ShieldPlus}
          title={
            filtersActive
              ? "No tokens match these filters"
              : "No honeytokens deployed yet"
          }
          description={
            filtersActive
              ? "Try a different status, type, or search term."
              : "Generate your first fake credential, file, or endpoint to start watching for intruders."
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

      {!isLoading && !isError && data && data.tokens.length > 0 && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {data.tokens.map((token) => (
            <TokenCard key={token.id} token={token} />
          ))}
        </div>
      )}
    </div>
  );
}
