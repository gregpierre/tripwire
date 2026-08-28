"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { deployToken, getToken, getTokens, updateTokenStatus } from "@/lib/api/tokens";
import type { DeployTokenRequest, GetTokensParams, TokenStatus } from "@/lib/api/types";

/**
 * Centralized query keys so a mutation can invalidate "every token list,
 * regardless of filters" (tokenKeys.all) as well as one specific detail view
 * (tokenKeys.detail(id)) without the two places having to agree on a string
 * by convention.
 */
export const tokenKeys = {
  all: ["tokens"] as const,
  lists: () => [...tokenKeys.all, "list"] as const,
  list: (params: GetTokensParams) => [...tokenKeys.lists(), params] as const,
  details: () => [...tokenKeys.all, "detail"] as const,
  detail: (id: string) => [...tokenKeys.details(), id] as const,
};

export function useTokens(params: GetTokensParams = {}) {
  return useQuery({
    queryKey: tokenKeys.list(params),
    queryFn: () => getTokens(params),
  });
}

export function useToken(id: string) {
  return useQuery({
    queryKey: tokenKeys.detail(id),
    queryFn: () => getToken(id),
  });
}

export function useDeployToken() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (req: DeployTokenRequest) => deployToken(req),
    onSuccess: () => {
      // The new token needs to show up in every list view (dashboard,
      // filtered or not) the moment the wizard finishes.
      queryClient.invalidateQueries({ queryKey: tokenKeys.lists() });
    },
  });
}

export function useUpdateTokenStatus() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id, status }: { id: string; status: TokenStatus }) =>
      updateTokenStatus(id, status),
    onSuccess: () => {
      // Invalidate every list (any filter combination) and every detail view
      // rather than trying to patch the cache by hand — with mock latency in
      // the 300-900ms range a refetch is cheap, and this is exactly the
      // pattern that keeps working unchanged once tokens/:id and PATCH
      // /tokens/:id are real network calls.
      queryClient.invalidateQueries({ queryKey: tokenKeys.all });
    },
  });
}
