/**
 * Trigger event endpoints — THE SWAP SEAM (see tokens.ts for the full note).
 */

import { getCurrentMockUserId } from "@/lib/mocks/current-user";
import { simulateLatency } from "@/lib/mocks/delay";
import { getUserEvents } from "@/lib/mocks/seed";

import type { GetEventsParams, GetEventsResponse } from "./types";

/** GET /events */
export async function getEvents(
  params: GetEventsParams = {},
): Promise<GetEventsResponse> {
  await simulateLatency();

  let results = getUserEvents(getCurrentMockUserId());

  if (params.tokenId) {
    results = results.filter((event) => event.tokenId === params.tokenId);
  }
  if (params.severity) {
    results = results.filter((event) => event.severity === params.severity);
  }
  // ISO 8601 UTC strings compare correctly as plain strings, so no Date parsing
  // is needed for range filtering.
  if (params.from) {
    results = results.filter((event) => event.timestamp >= params.from!);
  }
  if (params.to) {
    results = results.filter((event) => event.timestamp <= params.to!);
  }

  // Newest first — this is a feed, the most recent trigger is the one that
  // matters most.
  results = [...results].sort((a, b) => b.timestamp.localeCompare(a.timestamp));

  const page = params.page ?? 1;
  const pageSize = params.pageSize ?? 50;
  const start = (page - 1) * pageSize;

  return {
    events: results.slice(start, start + pageSize),
    total: results.length,
    page,
    pageSize,
  };
}
