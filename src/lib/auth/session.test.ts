import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Mocked at the module boundary: these tests are about the *refresh policy*
// (when do we renew?), not about the Cognito SDK itself, which we can't
// exercise without a live pool and a real account.
vi.mock("./auth-client", () => ({
  getCurrentSession: vi.fn(),
  getSessionExpiry: vi.fn(),
}));

const { getCurrentSession, getSessionExpiry } = await import("./auth-client");
const { isAuthenticated, refreshIfNeeded, forceRefresh } = await import("./session");

const mockGetCurrentSession = vi.mocked(getCurrentSession);
const mockGetSessionExpiry = vi.mocked(getSessionExpiry);

/** A session object with just the surface session.ts touches. */
function validSession() {
  return { isValid: () => true } as unknown as Awaited<
    ReturnType<typeof getCurrentSession>
  >;
}

function nowSeconds() {
  return Math.floor(Date.now() / 1000);
}

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("refreshIfNeeded", () => {
  it("does not refresh a token with plenty of life left", async () => {
    mockGetSessionExpiry.mockResolvedValue(nowSeconds() + 50 * 60); // 50 min

    await expect(refreshIfNeeded()).resolves.toBe(true);

    // The whole point: no round trip when the token is fine.
    expect(mockGetCurrentSession).not.toHaveBeenCalled();
  });

  /**
   * The bug this design exists to prevent: a token that is still *technically*
   * valid but about to expire gets renewed now, rather than expiring in the
   * middle of the next action.
   */
  it("refreshes a token that is valid but inside the 5-minute margin", async () => {
    mockGetSessionExpiry.mockResolvedValue(nowSeconds() + 60); // 1 min left
    mockGetCurrentSession.mockResolvedValue(validSession());

    await expect(refreshIfNeeded()).resolves.toBe(true);
    expect(mockGetCurrentSession).toHaveBeenCalled();
  });

  it("refreshes an already-expired token", async () => {
    mockGetSessionExpiry.mockResolvedValue(nowSeconds() - 120);
    mockGetCurrentSession.mockResolvedValue(validSession());

    await expect(refreshIfNeeded()).resolves.toBe(true);
    expect(mockGetCurrentSession).toHaveBeenCalled();
  });

  it("reports logged-out when there is no session at all", async () => {
    mockGetSessionExpiry.mockResolvedValue(null);

    await expect(refreshIfNeeded()).resolves.toBe(false);
    expect(mockGetCurrentSession).not.toHaveBeenCalled();
  });

  /**
   * The terminal case: the 30-day refresh token has itself expired, so no
   * amount of refreshing can recover. Must resolve false (caller redirects to
   * /login) rather than reject — this is a normal outcome, not an error.
   */
  it("reports logged-out, without throwing, when the refresh token is dead", async () => {
    mockGetSessionExpiry.mockResolvedValue(nowSeconds() - 60);
    mockGetCurrentSession.mockResolvedValue(null);

    await expect(refreshIfNeeded()).resolves.toBe(false);
  });

  it("treats a token expiring exactly at the margin boundary as needing refresh", async () => {
    mockGetSessionExpiry.mockResolvedValue(nowSeconds() + 5 * 60);
    mockGetCurrentSession.mockResolvedValue(validSession());

    await expect(refreshIfNeeded()).resolves.toBe(true);
    expect(mockGetCurrentSession).toHaveBeenCalled();
  });
});

describe("forceRefresh", () => {
  it("refreshes without consulting expiry (the woke-from-sleep case)", async () => {
    mockGetCurrentSession.mockResolvedValue(validSession());

    await expect(forceRefresh()).resolves.toBe(true);
    expect(mockGetSessionExpiry).not.toHaveBeenCalled();
  });

  it("reports logged-out when the session cannot be recovered", async () => {
    mockGetCurrentSession.mockResolvedValue(null);

    await expect(forceRefresh()).resolves.toBe(false);
  });
});

describe("isAuthenticated", () => {
  it("is true with a session and false without", async () => {
    mockGetCurrentSession.mockResolvedValue(validSession());
    await expect(isAuthenticated()).resolves.toBe(true);

    mockGetCurrentSession.mockResolvedValue(null);
    await expect(isAuthenticated()).resolves.toBe(false);
  });
});
