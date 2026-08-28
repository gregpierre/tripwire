"use client";

import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { tokenTypeLabel } from "@/lib/token-display";
import type { TokenStatus, TokenTypesResponse } from "@/lib/api/types";

export interface TokenFiltersState {
  status: TokenStatus | "all";
  type: string;
  search: string;
}

interface TokenFiltersProps {
  value: TokenFiltersState;
  onChange: (next: TokenFiltersState) => void;
  /**
   * Type options come from GET /api/token-types rather than a hardcoded list,
   * so a type the backend adds shows up here without a frontend change.
   */
  catalogue?: TokenTypesResponse;
}

const STATUS_TABS: { value: TokenFiltersState["status"]; label: string }[] = [
  { value: "all", label: "All" },
  { value: "armed", label: "Armed" },
  { value: "triggered", label: "Triggered" },
  { value: "disabled", label: "Disabled" },
];

export function TokenFilters({ value, onChange, catalogue }: TokenFiltersProps) {
  const types = Object.keys(catalogue?.types ?? {});

  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <Tabs
        value={value.status}
        onValueChange={(status) =>
          onChange({ ...value, status: status as TokenFiltersState["status"] })
        }
      >
        <TabsList>
          {STATUS_TABS.map((tab) => (
            <TabsTrigger key={tab.value} value={tab.value}>
              {tab.label}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      <div className="flex gap-2">
        <Select
          value={value.type}
          onValueChange={(type) => type && onChange({ ...value, type })}
        >
          <SelectTrigger className="w-[190px]" aria-label="Token type">
            {/* Base UI renders the raw value unless given a function child. */}
            <SelectValue placeholder="All types">
              {(v: string) => (v === "all" ? "All types" : tokenTypeLabel(v, catalogue))}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All types</SelectItem>
            {types.map((type) => (
              <SelectItem key={type} value={type}>
                {tokenTypeLabel(type, catalogue)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Input
          type="search"
          aria-label="Search tokens by name or placement"
          placeholder="Search name or placement…"
          value={value.search}
          onChange={(e) => onChange({ ...value, search: e.target.value })}
          className="w-[220px]"
        />
      </div>
    </div>
  );
}
