import { CognitoUserPool } from "amazon-cognito-identity-js";

/**
 * Cognito configuration and the single CognitoUserPool instance.
 *
 * The pool id and client id are `NEXT_PUBLIC_` because they must reach the
 * browser, and that is correct rather than a leak: like an OAuth client id,
 * they identify *which* pool to talk to and authorize nothing on their own.
 * The security boundary is the user's password plus Cognito's rate limiting.
 * See docs/cognito-setup.md.
 */

export const cognitoConfig = {
  userPoolId: process.env.NEXT_PUBLIC_COGNITO_USER_POOL_ID,
  clientId: process.env.NEXT_PUBLIC_COGNITO_CLIENT_ID,
  region: process.env.NEXT_PUBLIC_COGNITO_REGION,
} as const;

export function isCognitoConfigured(): boolean {
  return Boolean(cognitoConfig.userPoolId && cognitoConfig.clientId);
}

let pool: CognitoUserPool | null = null;

/**
 * Lazily constructs the pool.
 *
 * Lazy for two reasons: CognitoUserPool defaults to `localStorage` for its
 * token bookkeeping, which doesn't exist during server rendering; and building
 * it at module scope would throw at import time on a misconfigured deploy,
 * taking down pages that don't need auth at all.
 */
export function getUserPool(): CognitoUserPool {
  if (!cognitoConfig.userPoolId || !cognitoConfig.clientId) {
    throw new Error(
      "Cognito is not configured. Set NEXT_PUBLIC_COGNITO_USER_POOL_ID and " +
        "NEXT_PUBLIC_COGNITO_CLIENT_ID in .env.local — see docs/cognito-setup.md.",
    );
  }

  pool ??= new CognitoUserPool({
    UserPoolId: cognitoConfig.userPoolId,
    ClientId: cognitoConfig.clientId,
  });

  return pool;
}

/** Test hook: drops the memoized pool so a fresh config can be picked up. */
export function resetUserPoolForTests(): void {
  pool = null;
}
