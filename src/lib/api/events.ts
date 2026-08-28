/**
 * Event endpoints — THE SWAP SEAM (see tokens.ts for the full note).
 */

import * as mock from "@/lib/mocks/mock-api";

import { isRealApiEnabled } from "./config";
import { apiFetch } from "./http-client";
import type { ListEventsParams, ListEventsResponse } from "./types";

/**
 * GET /api/events — newest first.
 *
 * `include_benign` defaults to true server-side, and the UI should keep it
 * that way: crawler, link_preview and self_test events are noise the system
 * caught *on purpose*, and being able to see "we suppressed 40 Slack unfurls"
 * is what makes the suppression trustworthy. De-emphasise them, don't hide
 * them.
 */
export function listEvents(params: ListEventsParams = {}): Promise<ListEventsResponse> {
  if (!isRealApiEnabled()) return mock.listEvents(params);

  return apiFetch<ListEventsResponse>("/api/events", {
    query: {
      token_id: params.token_id,
      since: params.since,
      limit: params.limit ?? 200,
      include_benign: params.include_benign,
    },
  });
}
