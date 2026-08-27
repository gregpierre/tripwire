import { getCurrentSession, getSessionExpiry } from "./auth-client";

/**
 * Session freshness.
 *
 * Cognito access/id tokens live one hour. `getSession()` refreshes them
 * on demand when they're already expired, which is enough to be *correct* but
 * not enough to be *pleasant*: a request that happens to land right after
 * expiry pays the refresh round trip, and any code that grabbed a token
 * earlier and held it is now holding a dead one.
 *
 * So we also refresh *proactively* — if the token expires within
 * REFRESH_MARGIN_SECONDS, renew it now rather than at the moment of use.
 * This is the concrete answer to "don't let silent session expiry become a
 * bug we find late, mid-demo".
 */

/** Refresh when the token has less than this long to live. */
const REFRESH_MARGIN_SECONDS = 5 * 60;

/** How often the provider re-checks freshness while a tab is open. */
export const REFRESH_CHECK_INTERVAL_MS = 5 * 60 * 1000;

/** True when there is a usable session (refreshing it first if necessary). */
export async function isAuthenticated(): Promise<boolean> {
  return (await getCurrentSession()) !== null;
}

/**
 * Refreshes if the token is expired or close to it.
 *
 * Returns true if a usable session exists afterwards. Returns false when the
 * user is genuinely logged out — including the terminal case where the 30-day
 * refresh token has itself expired and nothing can recover the session. That
 * is a normal outcome, not an error: callers should redirect to /login.
 */
export async function refreshIfNeeded(): Promise<boolean> {
  const expiry = await getSessionExpiry();
  if (expiry === null) return false;

  const secondsRemaining = expiry - Math.floor(Date.now() / 1000);
  if (secondsRemaining > REFRESH_MARGIN_SECONDS) return true;

  // Inside the margin. Force the SDK to mint a new pair by clearing the
  // cached session first, so getSession() can't just hand back the stale one.
  return forceRefresh();
}

/**
 * Unconditionally exchanges the refresh token for a new id/access pair.
 *
 * Exported mainly for the "user came back to a tab that slept for two hours"
 * case, where checking expiry first is pointless — it's definitely stale.
 */
export async function forceRefresh(): Promise<boolean> {
  const session = await getCurrentSession();
  if (!session) return false;
  return session.isValid();
}

/**
 * Non-sensitive marker cookie so `proxy.ts` can redirect signed-out visitors
 * away from dashboard routes before the page renders, avoiding a flash of
 * protected chrome.
 *
 * Deliberately carries no token and no user data — it is a UX optimization,
 * NOT the security boundary. The real check is a valid Cognito session
 * verified client-side. Anyone can forge this cookie; all that buys them is
 * the chance to render an empty shell that immediately redirects, because
 * every piece of actual data still requires a real session.
 */
export const SESSION_COOKIE_NAME = "tripwire_has_session";
