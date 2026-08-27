import { describe, expect, it } from "vitest";

import {
  getAuthErrorMessage,
  isCodeExpired,
  isUserNotConfirmed,
} from "./auth-errors";

/** Cognito errors arrive as objects carrying `name` (newer) or `code` (legacy). */
function cognitoError(name: string) {
  return Object.assign(new Error("raw sdk message"), { name });
}

describe("getAuthErrorMessage", () => {
  /**
   * The security-relevant one: "no such account" and "wrong password" must be
   * indistinguishable, or the login form becomes an oracle for checking
   * whether an email is registered.
   */
  it("returns an identical message for wrong-password and unknown-user", () => {
    const wrongPassword = getAuthErrorMessage(cognitoError("NotAuthorizedException"));
    const noSuchUser = getAuthErrorMessage(cognitoError("UserNotFoundException"));

    expect(wrongPassword).toBe(noSuchUser);
    expect(wrongPassword).toBe("Incorrect email or password.");
    // Must not hint at which half was wrong.
    expect(wrongPassword).not.toMatch(/account|exist|found|registered/i);
  });

  it("maps password-policy failures to actionable guidance", () => {
    expect(getAuthErrorMessage(cognitoError("InvalidPasswordException"))).toMatch(
      /8 characters/i,
    );
  });

  it("maps code errors distinctly so the confirm form can guide the user", () => {
    expect(getAuthErrorMessage(cognitoError("CodeMismatchException"))).toMatch(
      /isn't right/i,
    );
    expect(getAuthErrorMessage(cognitoError("ExpiredCodeException"))).toMatch(
      /expired/i,
    );
  });

  it("maps throttling to a wait-and-retry message", () => {
    expect(getAuthErrorMessage(cognitoError("LimitExceededException"))).toMatch(
      /too many/i,
    );
    expect(getAuthErrorMessage(cognitoError("TooManyRequestsException"))).toMatch(
      /too many/i,
    );
  });

  it("reads the legacy `code` property when `name` is absent", () => {
    const legacy = { code: "NotAuthorizedException", message: "x" };
    expect(getAuthErrorMessage(legacy)).toBe("Incorrect email or password.");
  });

  /**
   * Unknown errors must not reach the user verbatim — raw SDK strings leak
   * internals and read as a crash.
   */
  it("falls back to a generic message for unrecognized errors", () => {
    expect(getAuthErrorMessage(cognitoError("SomeBrandNewException"))).toBe(
      "Something went wrong. Please try again.",
    );
    expect(getAuthErrorMessage(new Error("kaboom"))).toBe(
      "Something went wrong. Please try again.",
    );
  });

  it("survives non-error values without throwing", () => {
    expect(getAuthErrorMessage(null)).toBeTruthy();
    expect(getAuthErrorMessage(undefined)).toBeTruthy();
    expect(getAuthErrorMessage("a string")).toBeTruthy();
  });
});

describe("error predicates", () => {
  it("detects an unconfirmed account, which the login form must route on", () => {
    expect(isUserNotConfirmed(cognitoError("UserNotConfirmedException"))).toBe(true);
    expect(isUserNotConfirmed(cognitoError("NotAuthorizedException"))).toBe(false);
  });

  it("detects an expired confirmation code", () => {
    expect(isCodeExpired(cognitoError("ExpiredCodeException"))).toBe(true);
    expect(isCodeExpired(cognitoError("CodeMismatchException"))).toBe(false);
  });
});
