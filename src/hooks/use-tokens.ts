"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { deployToken, getToken, getTokens, updateTokenStatus } from "@/lib/api/tokens";
import type {
  DeployTokenRequest,
  GetTokenResponse,
  GetTokensParams,
  GetTokensResponse,
  TokenStatus,
} from "@/lib/api/types";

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

/**
 * Toggles a token between armed and disabled, optimistically.
 *
 * This used to wait for the write and then invalidate everything, which meant
 * the user sat through two round trips before the badge changed — the write
 * itself, then a full list refetch. A status toggle is small, safe, and
 * trivially reversible, which is the textbook case for an optimistic update.
 *
 * The failure direction that matters: optimistically showing "Armed" when the
 * write actually failed would tell someone a token is watching when it isn't.
 * That's why `onError` restores the exact previous cache rather than guessing,
 * and why the caller raises a loud error rather than a quiet one.
 */
export function useUpdateTokenStatus() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id, status }: { id: string; status: TokenStatus }) =>
      updateTokenStatus(id, status),

    onMutate: async ({ id, status }) => {
      // Stop any in-flight read from landing after us and clobbering the
      // optimistic value with pre-mutation data.
      await queryClient.cancelQueries({ queryKey: tokenKeys.all });

      // Snapshot every affected entry so a failure restores exactly what was
      // there, rather than reconstructing an assumed previous state.
      const previous = queryClient.getQueriesData({ queryKey: tokenKeys.all });

      queryClient.setQueriesData<GetTokensResponse>(
        { queryKey: tokenKeys.lists() },
        (old) =>
          old && {
            ...old,
            tokens: old.tokens.map((t) => (t.id === id ? { ...t, status } : t)),
          },
      );

      queryClient.setQueryData<GetTokenResponse>(
        tokenKeys.detail(id),
        (old) => old && { ...old, token: { ...old.token, status } },
      );

      return { previous };
    },

    onError: (_error, _variables, context) => {
      for (const [key, data] of context?.previous ?? []) {
        queryClient.setQueryData(key, data);
      }
    },

    onSettled: () => {
      // Refetch in the background, after the UI has already updated. This
      // isn't for the status itself — it's because a *filtered* list (the
      // "Armed" tab, say) should drop a token that no longer matches, and
      // that's membership the client can't correctly decide on its own.
      queryClient.invalidateQueries({ queryKey: tokenKeys.all });
    },
  });
}
