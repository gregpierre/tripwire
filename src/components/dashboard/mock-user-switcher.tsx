"use client";

import { useSyncExternalStore } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { FlaskConical } from "lucide-react";

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  getCurrentMockUserId,
  getServerMockUserId,
  MOCK_USER_IDS,
  MOCK_USER_LABELS,
  setCurrentMockUserId,
  subscribeToMockUser,
  type MockUserId,
} from "@/lib/mocks/current-user";

/**
 * Dev-only control for switching which seeded mock account the dashboard
 * reads.
 *
 * Auth is real, but token data is mocked and seeded for two fictional users,
 * so a freshly signed-up Cognito account has no data of its own. This picks
 * which seeded bucket to view — and, more usefully, makes per-user isolation
 * something you can *demonstrate* (switch, watch the whole dashboard change)
 * rather than only assert in a test.
 *
 * Disappears entirely in production builds: `NODE_ENV` is statically replaced
 * at build time, so the early return becomes `if (false)` and the component
 * body is dead code the bundler drops.
 */
export function MockUserSwitcher() {
  // The acting user lives in localStorage, which the server can't read.
  // useSyncExternalStore is the primitive for exactly this: it uses the
  // server snapshot during hydration and swaps in the real value afterwards,
  // so there's no hydration mismatch and no setState inside an effect.
  const userId = useSyncExternalStore(
    subscribeToMockUser,
    getCurrentMockUserId,
    getServerMockUserId,
  );
  const queryClient = useQueryClient();

  if (process.env.NODE_ENV === "production") return null;

  function handleChange(next: MockUserId) {
    setCurrentMockUserId(next);
    // The mock api reads the acting user at call time, so every cached
    // response is now for the wrong account. Clear the lot rather than
    // invalidating specific keys — this is a whole-identity change, which is
    // exactly the case `clear()` is for.
    queryClient.clear();
  }

  return (
    <div className="flex flex-col gap-1.5 rounded-md border border-dashed p-2 group-data-[collapsible=icon]:hidden">
      <span className="text-muted-foreground flex items-center gap-1 text-[11px] font-medium">
        <FlaskConical className="size-3" />
        Dev: mock data account
      </span>
      <Select value={userId} onValueChange={(next) => handleChange(next as MockUserId)}>
        <SelectTrigger size="sm" className="w-full" aria-label="Mock data account">
          {/*
            Base UI's SelectValue renders the raw value unless given a
            function child to format it — otherwise the trigger reads
            "usr_demo" rather than a human label.
          */}
          <SelectValue>
            {(value: MockUserId) => MOCK_USER_LABELS[value] ?? value}
          </SelectValue>
        </SelectTrigger>
        <SelectContent>
          {MOCK_USER_IDS.map((id) => (
            <SelectItem key={id} value={id}>
              {MOCK_USER_LABELS[id]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
