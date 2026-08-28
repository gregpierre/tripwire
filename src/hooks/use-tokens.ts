"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import {
  createToken,
  deleteToken,
  getToken,
  getTokenTypes,
  listTokens,
  updateToken,
} from "@/lib/api/tokens";
import type {
  CreateTokenRequest,
  ListTokensParams,
  ListTokensResponse,
  Token,
  UpdateTokenRequest,
} from "@/lib/api/types";

/**
 * Centralized query keys, so a mutation can invalidate "every token list"
 * and one specific detail view without two places agreeing on a string by
 * convention.
 */
export const tokenKeys = {
  all: ["tokens"] as const,
  lists: () => [...tokenKeys.all, "list"] as const,
  list: (params: ListTokensParams) => [...tokenKeys.lists(), params] as const,
  details: () => [...tokenKeys.all, "detail"] as const,
  detail: (id: string) => [...tokenKeys.details(), id] as const,
  types: () => ["token-types"] as const,
};

export function useTokens(params: ListTokensParams = {}) {
  return useQuery({
    queryKey: tokenKeys.list(params),
    queryFn: () => listTokens(params),
  });
}

export function useToken(id: string) {
  return useQuery({
    queryKey: tokenKeys.detail(id),
    queryFn: () => getToken(id),
  });
}

/**
 * The token-type catalogue that drives the wizard.
 *
 * Served by the backend precisely so the wizard and the generator cannot
 * drift apart, so it must never be hardcoded client-side. It changes about as
 * often as a deploy, hence the long stale time.
 */
export function useTokenTypes() {
  return useQuery({
    queryKey: tokenKeys.types(),
    queryFn: getTokenTypes,
    staleTime: 60 * 60 * 1000,
  });
}

export function useCreateToken() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (req: CreateTokenRequest) => createToken(req),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: tokenKeys.lists() });
    },
  });
}

/**
 * Updates a token, optimistically.
 *
 * The failure direction that matters: optimistically showing "armed" when the
 * write actually failed would tell someone a token is watching when it isn't.
 * `onError` restores the exact previous cache rather than guessing, and the
 * caller raises a loud error.
 */
export function useUpdateToken() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: UpdateTokenRequest }) =>
      updateToken(id, patch),

    onMutate: async ({ id, patch }) => {
      // Stop an in-flight read landing after us with pre-mutation data.
      await queryClient.cancelQueries({ queryKey: tokenKeys.all });
      const previous = queryClient.getQueriesData({ queryKey: tokenKeys.all });

      queryClient.setQueriesData<ListTokensResponse>(
        { queryKey: tokenKeys.lists() },
        (old) =>
          old && {
            ...old,
            tokens: old.tokens.map((t) => (t.token_id === id ? { ...t, ...patch } : t)),
          },
      );
      queryClient.setQueryData<Token>(
        tokenKeys.detail(id),
        (old) => old && { ...old, ...patch },
      );

      return { previous };
    },

    onError: (_error, _variables, context) => {
      for (const [key, data] of context?.previous ?? []) {
        queryClient.setQueryData(key, data);
      }
    },

    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: tokenKeys.all });
    },
  });
}

export function useDeleteToken() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: string) => deleteToken(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: tokenKeys.all });
    },
  });
}
