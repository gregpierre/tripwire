/**
 * Chooses between the real backend and the seeded mock layer.
 *
 * Set `NEXT_PUBLIC_API_BASE_URL` and every api call goes to the real backend
 * in `backend/`. Leave it unset and the app runs on seeded fixtures.
 *
 * Unset is the default on purpose: the deployed demo has no backend behind it
 * yet, and a public demo that errors on every request is worse than one
 * running on obviously-labelled sample data. Turning the real backend on is a
 * one-variable change in Vercel once it's deployed.
 */

export const API_BASE_URL = process.env.NEXT_PUBLIC_API_BASE_URL?.replace(/\/+$/, "") ?? "";

export function isRealApiEnabled(): boolean {
  return API_BASE_URL.length > 0;
}

/**
 * Bearer token for local development against the backend's
 * `TRIPWIRE_DEV_API_TOKEN`.
 *
 * Only consulted when there is no Cognito session — in production the real
 * Cognito token wins, and the backend refuses to boot with a dev token set
 * when TRIPWIRE_ENV=prod, so this cannot become a production bypass.
 */
export const DEV_API_TOKEN = process.env.NEXT_PUBLIC_DEV_API_TOKEN ?? "";
