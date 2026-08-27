/**
 * Mock identity resolution.
 *
 * In production, "which user is this?" is answered by the backend reading the
 * Cognito JWT off the request — the client never gets to name the user whose
 * data it wants. This module is the local stand-in for that step, and it is
 * deliberately the ONLY place a user id enters the mock api layer, so the
 * request/response contract in `lib/api/types.ts` stays userId-free.
 *
 * When Person A's backend lands, this file is deleted: the api functions stop
 * calling `getCurrentMockUserId()` and start sending an Authorization header
 * instead.
 */

/** The users present in mocks/data/*.json. */
export const MOCK_USER_IDS = ["usr_demo", "usr_second"] as const;

export type MockUserId = (typeof MOCK_USER_IDS)[number];

let currentUserId: MockUserId = "usr_demo";

export function getCurrentMockUserId(): MockUserId {
  return currentUserId;
}

/**
 * Switch the acting user. Exists so we can actually *prove* per-user isolation
 * during development (flip the user, confirm the dashboard contents change)
 * rather than assuming the real backend will scope correctly later.
 */
export function setCurrentMockUserId(userId: MockUserId): void {
  currentUserId = userId;
}
