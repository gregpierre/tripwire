"use client";

import { useQuery } from "@tanstack/react-query";

import { getEvents } from "@/lib/api/events";
import type { GetEventsParams } from "@/lib/api/types";

export const eventKeys = {
  all: ["events"] as const,
  lists: () => [...eventKeys.all, "list"] as const,
  list: (params: GetEventsParams) => [...eventKeys.lists(), params] as const,
};

export function useEvents(params: GetEventsParams = {}) {
  return useQuery({
    queryKey: eventKeys.list(params),
    queryFn: () => getEvents(params),
  });
}
