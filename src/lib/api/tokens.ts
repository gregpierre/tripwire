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
  buildApiEndpointArtifact,
  buildAwsKeyArtifact,
  buildDbRowArtifact,
  buildDecoyFileArtifact,
  generateTokenId,
} from "@/lib/mocks/token-generators";

import {
  ApiError,
  type DeployTokenRequest,
  type DeployTokenResponse,
  type GetTokenResponse,
  type GetTokensParams,
  type GetTokensResponse,
  type Token,
  type TokenMetadata,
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

/** POST /tokens/deploy */
export async function deployToken(req: DeployTokenRequest): Promise<DeployTokenResponse> {
  // Generation feels heavier than a read — the mutation the UI should treat
  // as genuinely "working", not instant.
  await simulateLatency(800, 1800);

  const id = generateTokenId();
  let metadata: TokenMetadata;
  let snippet: string;

  switch (req.config.type) {
    case "aws-access-key": {
      const built = buildAwsKeyArtifact(req.config, req.name, req.placementHint);
      metadata = built.metadata;
      snippet = built.snippet;
      break;
    }
    case "database-row": {
      const built = buildDbRowArtifact(req.config, req.placementHint);
      metadata = built.metadata;
      snippet = built.snippet;
      break;
    }
    case "decoy-file": {
      const built = buildDecoyFileArtifact(req.config, req.placementHint);
      metadata = built.metadata;
      snippet = built.snippet;
      break;
    }
    case "api-endpoint": {
      const built = buildApiEndpointArtifact(req.config, req.placementHint);
      metadata = built.metadata;
      snippet = built.snippet;
      break;
    }
  }

  const token: Token = {
    id,
    name: req.name,
    type: req.config.type,
    status: "armed",
    createdAt: new Date().toISOString(),
    lastTriggeredAt: null,
    triggerCount: 0,
    alertChannels: req.alertChannels,
    metadata,
    tags: req.tags ?? [],
  };

  const userId = getCurrentMockUserId();
  setUserTokens(userId, [token, ...getUserTokens(userId)]);

  // downloadUrl is intentionally omitted: in mock mode there's no server-side
  // file storage to link to (see the doc comment on DecoyFileMetadata). The
  // wizard's result step downloads directly from `snippet` instead.
  return { token, snippet };
}
