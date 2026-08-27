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
import { TOKEN_TYPE_META } from "@/lib/token-display";
import type { TokenStatus, TokenType } from "@/lib/api/types";

export interface TokenFiltersState {
  status: TokenStatus | "all";
  type: TokenType | "all";
  search: string;
}

interface TokenFiltersProps {
  value: TokenFiltersState;
  onChange: (next: TokenFiltersState) => void;
}

const STATUS_TABS: { value: TokenFiltersState["status"]; label: string }[] = [
  { value: "all", label: "All" },
  { value: "armed", label: "Armed" },
  { value: "triggered", label: "Triggered" },
  { value: "disabled", label: "Disabled" },
];

export function TokenFilters({ value, onChange }: TokenFiltersProps) {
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
          onValueChange={(type) =>
            onChange({ ...value, type: type as TokenFiltersState["type"] })
          }
        >
          <SelectTrigger className="w-[180px]" aria-label="Token type">
            {/*
              Base UI's SelectValue shows the raw value unless given a
              function child to format it — without this the trigger reads
              "aws-access-key" instead of "AWS access key".
            */}
            <SelectValue placeholder="All types">
              {(value: TokenFiltersState["type"]) =>
                value === "all" ? "All types" : (TOKEN_TYPE_META[value]?.label ?? value)
              }
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All types</SelectItem>
            {Object.entries(TOKEN_TYPE_META).map(([type, meta]) => (
              <SelectItem key={type} value={type}>
                {meta.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Input
          type="search"
          aria-label="Search tokens by name"
          placeholder="Search by name…"
          value={value.search}
          onChange={(e) => onChange({ ...value, search: e.target.value })}
          className="w-[200px]"
        />
      </div>
    </div>
  );
}
