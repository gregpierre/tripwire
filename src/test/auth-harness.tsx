import { vi } from "vitest";

import type { AuthUser } from "@/lib/auth/auth-client";

/**
 * Test doubles for the auth forms.
 *
 * The forms are mounted with a stubbed `useAuth` rather than the real
 * provider: the real one talks to a live Cognito pool, which would make these
 * tests network-dependent, slow, and reliant on real accounts existing. What
 * these tests are actually about is the form's *behavior* — validation, error
 * display, and which route each outcome navigates to — so the auth calls are
 * the right seam to stub.
 *
 * The Cognito wrapper itself is covered separately (auth-errors.test.ts,
 * session.test.ts), and the real end-to-end flow is verified by hand against
 * the live pool.
 */

export function createAuthStubs() {
  return {
    login: vi.fn<(email: string, password: string) => Promise<AuthUser>>(),
    signup: vi.fn<(email: string, password: string) => Promise<void>>(),
    confirmSignup: vi.fn<(email: string, code: string) => Promise<void>>(),
    resendCode: vi.fn<(email: string) => Promise<void>>(),
    logout: vi.fn<() => Promise<void>>(),
  };
}

/** A Cognito-shaped error, which the SDK discriminates on `name`. */
export function cognitoError(name: string) {
  return Object.assign(new Error(`stub ${name}`), { name });
}
