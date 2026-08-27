/**
 * Fake network latency.
 *
 * Every mock api call awaits this so the UI is developed against realistic
 * timing from day one — loading skeletons, disabled submit buttons and race
 * conditions all show up now rather than the first time we point at Person A's
 * real backend.
 */
export function simulateLatency(minMs = 300, maxMs = 900): Promise<void> {
  const ms = minMs + Math.random() * (maxMs - minMs);
  return new Promise((resolve) => setTimeout(resolve, ms));
}
