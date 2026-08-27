/**
 * Fake network latency.
 *
 * Every mock api call awaits this so the UI is developed against realistic
 * timing from day one — loading skeletons, disabled submit buttons and race
 * conditions all show up now rather than the first time we point at Person A's
 * real backend.
 *
 * Because that gets tiresome when you're clicking through the same flow fifty
 * times, it is tunable with `NEXT_PUBLIC_MOCK_LATENCY`:
 *
 *   NEXT_PUBLIC_MOCK_LATENCY=0     -> instant (also the default under test)
 *   NEXT_PUBLIC_MOCK_LATENCY=0.25  -> quarter speed, enough to see a skeleton
 *   NEXT_PUBLIC_MOCK_LATENCY=1     -> full simulated latency (default)
 *   NEXT_PUBLIC_MOCK_LATENCY=3     -> slow, for testing timeout/spinner states
 *
 * It is a multiplier rather than a boolean so we can also make things *slower*
 * on purpose — checking that a loading state looks right is much easier at 3x
 * than at 1x.
 */

/** Exported for tests; prefer `simulateLatency` in app code. */
export function parseLatencyMultiplier(raw: string | undefined): number {
  if (raw === undefined || raw === "") return 1;

  const parsed = Number(raw);
  // Ignore garbage rather than throwing — a typo in .env.local shouldn't take
  // the whole app down.
  if (!Number.isFinite(parsed) || parsed < 0) return 1;

  return parsed;
}

function resolveMultiplier(): number {
  // Tests should never pay for artificial latency.
  if (process.env.NODE_ENV === "test") return 0;

  return parseLatencyMultiplier(process.env.NEXT_PUBLIC_MOCK_LATENCY);
}

export function simulateLatency(minMs = 300, maxMs = 900): Promise<void> {
  const multiplier = resolveMultiplier();
  if (multiplier === 0) return Promise.resolve();

  const ms = (minMs + Math.random() * (maxMs - minMs)) * multiplier;
  return new Promise((resolve) => setTimeout(resolve, ms));
}
