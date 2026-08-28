import { getIdToken } from "@/lib/auth/auth-client";
import { isCognitoConfigured } from "@/lib/auth/cognito-config";

import { API_BASE_URL, DEV_API_TOKEN } from "./config";
import { ApiError } from "./types";

/**
 * Thin fetch wrapper for the real backend.
 *
 * Deliberately does no field renaming: `lib/api/types.ts` mirrors the
 * backend's shapes verbatim, so a response is returned as-is. Anything that
 * transformed shapes here would be a second place for the contract to drift.
 */

/**
 * The backend takes the owner from the verified JWT — there is no owner
 * parameter anywhere in the API, by design. So getting this header right IS
 * the authorization model.
 */
async function authHeader(): Promise<Record<string, string>> {
  if (isCognitoConfigured()) {
    const token = await getIdToken();
    if (token) return { Authorization: `Bearer ${token}` };
  }
  // Local development against TRIPWIRE_DEV_API_TOKEN.
  if (DEV_API_TOKEN) return { Authorization: `Bearer ${DEV_API_TOKEN}` };
  return {};
}

/** Pulls the most useful message out of a FastAPI error body. */
async function readError(response: Response): Promise<ApiError> {
  let detail: unknown;
  let message = `${response.status} ${response.statusText}`;

  try {
    const body = await response.json();
    detail = body?.detail ?? body;
    if (typeof body?.detail === "string") {
      message = body.detail;
    } else if (Array.isArray(body?.detail) && body.detail[0]?.msg) {
      // FastAPI 422 validation errors arrive as a list of {loc, msg, type}.
      message = body.detail.map((d: { msg: string }) => d.msg).join("; ");
    }
  } catch {
    // Non-JSON body (a proxy error page, say). Keep the status line.
  }

  if (response.status === 401) {
    message = "Your session has expired. Sign in again.";
  } else if (response.status === 404) {
    // 404 covers both "doesn't exist" and "not yours" — the backend refuses
    // to distinguish them so token ids can't be enumerated. Don't leak the
    // difference in the message either.
    message = "Not found.";
  }

  return new ApiError(message, response.status, detail);
}

export async function apiFetch<T>(
  path: string,
  init: RequestInit & { query?: Record<string, string | number | boolean | undefined> } = {},
): Promise<T> {
  const { query, headers, ...rest } = init;

  const url = new URL(`${API_BASE_URL}${path}`);
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined) url.searchParams.set(key, String(value));
  }

  let response: Response;
  try {
    response = await fetch(url, {
      ...rest,
      headers: {
        ...(rest.body ? { "Content-Type": "application/json" } : {}),
        ...(await authHeader()),
        ...headers,
      },
    });
  } catch (cause) {
    // A network failure has no status; 0 distinguishes it from any HTTP code.
    throw new ApiError("Couldn't reach the TripWire backend.", 0, cause);
  }

  if (!response.ok) throw await readError(response);

  // 204 No Content (DELETE) has no body to parse.
  if (response.status === 204) return undefined as T;

  return (await response.json()) as T;
}

/**
 * Downloads a decoy file.
 *
 * The route is authenticated, so a plain `<a href>` cannot work — the browser
 * wouldn't send the bearer token. Fetch it and hand the browser a blob.
 */
export async function fetchDecoyBlob(tokenId: string): Promise<Blob> {
  const url = `${API_BASE_URL}/api/tokens/${encodeURIComponent(tokenId)}/download`;
  const response = await fetch(url, { headers: await authHeader() });
  if (!response.ok) throw await readError(response);
  return await response.blob();
}
