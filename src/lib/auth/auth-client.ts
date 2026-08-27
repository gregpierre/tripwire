import {
  AuthenticationDetails,
  CognitoUser,
  CognitoUserAttribute,
  type CognitoUserSession,
} from "amazon-cognito-identity-js";

import { getUserPool } from "./cognito-config";

/**
 * Promise wrapper around the callback-based Cognito SDK — THE AUTH SEAM.
 *
 * This is the only module in the app that imports from
 * `amazon-cognito-identity-js`. Components use `useAuth()`; hooks and pages
 * use this. Swapping to Amplify v6, NextAuth-with-Cognito, or a different IdP
 * entirely means rewriting this one file, same idea as `lib/api/*` for data.
 */

export interface AuthUser {
  /** Cognito's stable unique id for the account. The real partition key. */
  sub: string;
  email: string;
  emailVerified: boolean;
}

function userFromSession(session: CognitoUserSession): AuthUser {
  const payload = session.getIdToken().payload;
  return {
    sub: String(payload.sub ?? ""),
    email: String(payload.email ?? ""),
    emailVerified: payload.email_verified === true,
  };
}

function cognitoUser(email: string): CognitoUser {
  return new CognitoUser({ Username: email, Pool: getUserPool() });
}

/**
 * Creates an account. Cognito emails a 6-digit code and leaves the account
 * UNCONFIRMED until `confirmSignUp` is called with it.
 */
export function signUp(email: string, password: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const attributes = [
      new CognitoUserAttribute({ Name: "email", Value: email }),
    ];

    getUserPool().signUp(email, password, attributes, [], (err) => {
      if (err) reject(err);
      else resolve();
    });
  });
}

export function confirmSignUp(email: string, code: string): Promise<void> {
  return new Promise((resolve, reject) => {
    // forceAliasCreation: false — don't let confirming this account steal an
    // email alias already attached to a different one.
    cognitoUser(email).confirmRegistration(code, false, (err) => {
      if (err) reject(err);
      else resolve();
    });
  });
}

export function resendConfirmationCode(email: string): Promise<void> {
  return new Promise((resolve, reject) => {
    cognitoUser(email).resendConfirmationCode((err) => {
      if (err) reject(err);
      else resolve();
    });
  });
}

/**
 * Signs in via SRP — the password itself is never transmitted, only values
 * derived from it (see docs/cognito-setup.md).
 */
export function signIn(email: string, password: string): Promise<AuthUser> {
  return new Promise((resolve, reject) => {
    const user = cognitoUser(email);
    const details = new AuthenticationDetails({
      Username: email,
      Password: password,
    });

    user.authenticateUser(details, {
      onSuccess: (session) => resolve(userFromSession(session)),
      onFailure: (err) => reject(err),
      // The pool is configured without MFA and without forced password
      // resets, so these challenge paths shouldn't fire. If one does, fail
      // loudly rather than hanging on a promise that never settles — a
      // silently pending login is far harder to diagnose than an error.
      newPasswordRequired: () =>
        reject(new Error("This account requires a new password.")),
      mfaRequired: () =>
        reject(new Error("This account requires MFA, which isn't supported yet.")),
      totpRequired: () =>
        reject(new Error("This account requires MFA, which isn't supported yet.")),
    });
  });
}

/**
 * Returns the current session, refreshing it if the access/id tokens have
 * expired.
 *
 * `getSession()` is the silent-refresh mechanism, not merely a getter: when
 * the cached tokens are stale it exchanges the 30-day refresh token for a new
 * pair automatically. Resolves `null` when there is no usable session — no
 * stored user, or the refresh token itself has finally expired — which the
 * caller should treat as "logged out", not as an error.
 */
export function getCurrentSession(): Promise<CognitoUserSession | null> {
  return new Promise((resolve) => {
    const user = getUserPool().getCurrentUser();
    if (!user) {
      resolve(null);
      return;
    }

    user.getSession((err: Error | null, session: CognitoUserSession | null) => {
      if (err || !session || !session.isValid()) {
        resolve(null);
        return;
      }
      resolve(session);
    });
  });
}

export async function getCurrentUser(): Promise<AuthUser | null> {
  const session = await getCurrentSession();
  return session ? userFromSession(session) : null;
}

/** The raw JWT, for the Authorization header once Person A's API is real. */
export async function getIdToken(): Promise<string | null> {
  const session = await getCurrentSession();
  return session ? session.getIdToken().getJwtToken() : null;
}

/** Unix seconds at which the current id token expires, or null. */
export async function getSessionExpiry(): Promise<number | null> {
  const session = await getCurrentSession();
  return session ? session.getIdToken().getExpiration() : null;
}

/**
 * Signs out.
 *
 * Prefers `globalSignOut`, which revokes the refresh token server-side so a
 * stolen token can't be replayed for the rest of its 30 days. That needs a
 * valid session, so it fails if the tokens already expired — in which case
 * the local `signOut()` still clears browser storage, which is the part that
 * matters on this device.
 */
export function signOut(): Promise<void> {
  return new Promise((resolve) => {
    const user = getUserPool().getCurrentUser();
    if (!user) {
      resolve();
      return;
    }

    user.getSession((err: Error | null, session: CognitoUserSession | null) => {
      if (!err && session?.isValid()) {
        user.globalSignOut({
          onSuccess: () => resolve(),
          onFailure: () => {
            user.signOut();
            resolve();
          },
        });
      } else {
        user.signOut();
        resolve();
      }
    });
  });
}
