/**
 * Token endpoints — THE SWAP SEAM.
 *
 * Components and hooks import from here and never from either implementation.
 * Which one runs is decided per call by `isRealApiEnabled()`, so switching the
 * whole app between seeded fixtures and the real backend in `backend/` is one
 * environment variable and no code change.
 *
 * Both sides return the backend's own shapes (see `types.ts`), so neither
 * branch translates anything.
 */

import * as mock from "@/lib/mocks/mock-api";

import { isRealApiEnabled } from "./config";
import { apiFetch, fetchDecoyBlob } from "./http-client";
import type {
  CreateTokenRequest,
  ListTokensParams,
  ListTokensResponse,
  Token,
  TokenTypesResponse,
  UpdateTokenRequest,
} from "./types";

/** GET /api/token-types — unauthenticated; drives the deploy wizard. */
export function getTokenTypes(): Promise<TokenTypesResponse> {
  return isRealApiEnabled()
    ? apiFetch<TokenTypesResponse>("/api/token-types")
    : mock.getTokenTypes();
}

/** GET /api/tokens — newest first. `artifacts.content` is stripped. */
export function listTokens(params: ListTokensParams = {}): Promise<ListTokensResponse> {
  return isRealApiEnabled()
    ? apiFetch<ListTokensResponse>("/api/tokens", { query: { limit: params.limit ?? 100 } })
    : mock.listTokens(params);
}

/** GET /api/tokens/{id} — returns the Token unwrapped. */
export function getToken(tokenId: string): Promise<Token> {
  return isRealApiEnabled()
    ? apiFetch<Token>(`/api/tokens/${encodeURIComponent(tokenId)}`)
    : mock.getToken(tokenId);
}

/** POST /api/tokens → 201, returning the token with its generated artifacts. */
export function createToken(req: CreateTokenRequest): Promise<Token> {
  return isRealApiEnabled()
    ? apiFetch<Token>("/api/tokens", { method: "POST", body: JSON.stringify(req) })
    : mock.createToken(req);
}

/** PATCH /api/tokens/{id} — returns the updated Token unwrapped. */
export function updateToken(tokenId: string, patch: UpdateTokenRequest): Promise<Token> {
  return isRealApiEnabled()
    ? apiFetch<Token>(`/api/tokens/${encodeURIComponent(tokenId)}`, {
        method: "PATCH",
        body: JSON.stringify(patch),
      })
    : mock.updateToken(tokenId, patch);
}

/**
 * DELETE /api/tokens/{id} → 204.
 *
 * Also retires the IAM user behind a live AWS token. Returns 204 even if that
 * cleanup fails, because a token the user asked to delete should leave the UI
 * regardless.
 */
export function deleteToken(tokenId: string): Promise<void> {
  return isRealApiEnabled()
    ? apiFetch<void>(`/api/tokens/${encodeURIComponent(tokenId)}`, { method: "DELETE" })
    : mock.deleteToken(tokenId);
}

/**
 * Downloads the decoy file for a token.
 *
 * In mock mode there is no server to fetch from, so the blob is built from the
 * artifacts already in hand. Both branches hand back a Blob so the caller is
 * identical either way.
 */
export async function downloadDecoy(token: Token): Promise<Blob> {
  if (isRealApiEnabled()) return fetchDecoyBlob(token.token_id);

  const content = token.artifacts.content ?? token.artifacts.preview ?? "";
  return new Blob([content], {
    type: token.artifacts.content_type ?? "text/plain;charset=utf-8",
  });
}
