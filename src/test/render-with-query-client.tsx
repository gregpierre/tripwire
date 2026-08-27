import type { ReactElement } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";

/**
 * Renders a component inside a fresh QueryClientProvider — needed by anything
 * that calls useQuery/useMutation (i.e. anything under src/hooks/use-*).
 *
 * A new QueryClient per call keeps tests isolated from each other. Retries
 * are disabled so a genuine failure surfaces immediately in the test output
 * instead of after React Query's default backoff delay.
 */
export function renderWithQueryClient(ui: ReactElement) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });

  return {
    ...render(<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>),
    // Exposed so tests can assert on cache behavior (e.g. that switching
    // identity clears it) rather than only on rendered output.
    queryClient,
  };
}
