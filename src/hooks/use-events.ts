"use client";

import { useQuery } from "@tanstack/react-query";

import { listEvents } from "@/lib/api/events";
import type { ListEventsParams } from "@/lib/api/types";

export const eventKeys = {
  all: ["events"] as const,
  lists: () => [...eventKeys.all, "list"] as const,
  list: (params: ListEventsParams) => [...eventKeys.lists(), params] as const,
};

export function useEvents(params: ListEventsParams = {}) {
  return useQuery({
    queryKey: eventKeys.list(params),
    queryFn: () => listEvents(params),
  });
}
