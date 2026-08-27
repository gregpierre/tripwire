/**
 * Mock identity resolution.
 *
 * In production, "which user is this?" is answered by the backend reading the
 * Cognito JWT off the request — the client never gets to name the user whose
 * data it wants. This module is the local stand-in for that step, and it is
 * deliberately the ONLY place a user id enters the mock api layer, so the
 * request/response contract in `lib/api/types.ts` stays userId-free.
 *
 * Auth in this app is REAL (Cognito), but the token data is mocked and seeded
 * for two fictional users. Rather than silently showing a freshly signed-up
 * account someone else's tokens, the acting mock user is chosen explicitly by
 * the dev-only switcher in the sidebar — which also makes per-user isolation
 * something you can demonstrate live, not just assert in tests.
 *
 * When Person A's backend lands, this file is deleted: the api functions stop
 * calling `getCurrentMockUserId()` and send an Authorization header instead,
 * and the real Cognito `sub` becomes the partition key.
 */

/** The users present in mocks/data/*.json. */
export const MOCK_USER_IDS = ["usr_demo", "usr_second"] as const;

export type MockUserId = (typeof MOCK_USER_IDS)[number];

export const MOCK_USER_LABELS: Record<MockUserId, string> = {
  usr_demo: "Demo account (8 tokens)",
  usr_second: "Second account (3 tokens)",
};

const STORAGE_KEY = "tripwire_mock_user";
const DEFAULT_USER: MockUserId = "usr_demo";

function isMockUserId(value: unknown): value is MockUserId {
  return MOCK_USER_IDS.includes(value as MockUserId);
}

let currentUserId: MockUserId | null = null;

const listeners = new Set<() => void>();

/**
 * Subscribe to switches. Lets React read this via `useSyncExternalStore`,
 * which is the correct primitive for a value that lives outside React and
 * differs between server and client (localStorage) — it renders the server
 * snapshot during hydration and only then swaps in the real one, so there's
 * no mismatch and no setState-in-effect.
 */
export function subscribeToMockUser(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The server has no localStorage, so it always sees the default. */
export function getServerMockUserId(): MockUserId {
  return DEFAULT_USER;
}

export function getCurrentMockUserId(): MockUserId {
  if (currentUserId !== null) return currentUserId;

  // Restore a previous choice so switching survives a reload. Guarded because
  // this module is imported by the api layer, which also evaluates on the
  // server where localStorage doesn't exist — and because a browser with site
  // data blocked throws on access rather than returning null.
  if (typeof window !== "undefined") {
    try {
      const stored = window.localStorage.getItem(STORAGE_KEY);
      if (isMockUserId(stored)) {
        currentUserId = stored;
        return stored;
      }
    } catch {
      // Ignore — fall through to the default.
    }
  }

  return DEFAULT_USER;
}

/**
 * Switch the acting user. Exists so we can actually *prove* per-user isolation
 * (flip the user, confirm the dashboard contents change) rather than assuming
 * the real backend will scope correctly later.
 */
export function setCurrentMockUserId(userId: MockUserId): void {
  currentUserId = userId;

  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(STORAGE_KEY, userId);
    } catch {
      // Non-fatal: the choice just won't survive a reload.
    }
  }

  for (const listener of listeners) listener();
}

/** Test hook: drops both the in-memory value and any persisted choice. */
export function resetCurrentMockUser(): void {
  currentUserId = null;
  if (typeof window !== "undefined") {
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore.
    }
  }
  for (const listener of listeners) listener();
}
