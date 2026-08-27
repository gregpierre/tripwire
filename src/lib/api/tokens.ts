/**
 * Token endpoints — THE SWAP SEAM.
 *
 * Components and hooks import from this file only. When Person A's backend is
 * ready, the bodies below become `fetch` calls to the real API and everything
 * upstream keeps working unchanged. Keep the signatures matching the contract
 * in `types.ts`, and keep mock-only concerns (latency, the in-memory store,
 * mock identity) out of the exported types.
 */

import { getCurrentMockUserId } from "@/lib/mocks/current-user";
import { simulateLatency } from "@/lib/mocks/delay";
import { getUserTokens, setUserTokens } from "@/lib/mocks/seed";

import {
  ApiError,
  type GetTokenResponse,
  type GetTokensParams,
  type GetTokensResponse,
  type Token,
  type UpdateTokenResponse,
  type TokenStatus,
} from "./types";

/** GET /tokens */
export async function getTokens(
  params: GetTokensParams = {},
): Promise<GetTokensResponse> {
  await simulateLatency();

  // Scoping happens here, before any filtering the caller asked for — the
  // caller can never widen the set beyond their own tokens.
  let results = getUserTokens(getCurrentMockUserId());

  if (params.status) {
    results = results.filter((token) => token.status === params.status);
  }
  if (params.type) {
    results = results.filter((token) => token.type === params.type);
  }
  if (params.search) {
    const needle = params.search.toLowerCase();
    results = results.filter((token) =>
      token.name.toLowerCase().includes(needle),
    );
  }

  // Newest first.
  results = [...results].sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const page = params.page ?? 1;
  const pageSize = params.pageSize ?? 20;
  const start = (page - 1) * pageSize;

  return {
    tokens: results.slice(start, start + pageSize),
    total: results.length,
    page,
    pageSize,
  };
}

/** GET /tokens/:id */
export async function getToken(id: string): Promise<GetTokenResponse> {
  await simulateLatency(100, 300);

  const token = getUserTokens(getCurrentMockUserId()).find((t) => t.id === id);

  // A token belonging to another user is reported as 404, not 403 — telling a
  // caller "this exists but isn't yours" leaks that the id is real.
  if (!token) {
    throw new ApiError(`Token ${id} not found`, 404);
  }

  return { token };
}

/** PATCH /tokens/:id */
export async function updateTokenStatus(
  id: string,
  status: TokenStatus,
): Promise<UpdateTokenResponse> {
  await simulateLatency(200, 600);

  const userId = getCurrentMockUserId();
  const tokens = getUserTokens(userId);
  const target = tokens.find((t) => t.id === id);

  if (!target) {
    throw new ApiError(`Token ${id} not found`, 404);
  }

  const updated: Token = { ...target, status };
  setUserTokens(
    userId,
    tokens.map((t) => (t.id === id ? updated : t)),
  );

  return { token: updated };
}

// deployToken() (POST /tokens/deploy) is added in chunk 8 alongside the
// per-type artifact generators, so the generator and its security writeup in
// docs/token-types/ are written together.
