import { describe, expect, it } from "vitest";

import { confirmSchema, loginSchema, signupSchema } from "./auth-schemas";

describe("signupSchema", () => {
  it("accepts a password meeting every rule", () => {
    const result = signupSchema.safeParse({
      email: "a@example.com",
      password: "Str0ng!pass",
    });
    expect(result.success).toBe(true);
  });

  it.each([
    ["too short", "Ab1!xy", /8 characters/],
    ["no uppercase", "str0ng!pass", /uppercase/],
    ["no lowercase", "STR0NG!PASS", /lowercase/],
    ["no number", "Strong!pass", /number/],
    ["no symbol", "Str0ngpass1", /symbol/],
  ])("rejects a password with %s", (_label, password, expected) => {
    const result = signupSchema.safeParse({ email: "a@example.com", password });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.map((i) => i.message).join(" ")).toMatch(expected);
    }
  });

  it("rejects a malformed email", () => {
    expect(signupSchema.safeParse({ email: "nope", password: "Str0ng!pass" }).success).toBe(
      false,
    );
  });
});

describe("loginSchema", () => {
  /**
   * Login deliberately does NOT apply the password policy. Enforcing it here
   * would tell an attacker which guesses are even policy-valid, and would lock
   * out any account whose password predates a policy change. The only correct
   * check on login is whether Cognito accepts it.
   */
  it("accepts any non-empty password, including policy-violating ones", () => {
    expect(loginSchema.safeParse({ email: "a@example.com", password: "x" }).success).toBe(
      true,
    );
    expect(
      loginSchema.safeParse({ email: "a@example.com", password: "old weak password" })
        .success,
    ).toBe(true);
  });

  it("still requires a password to be present", () => {
    expect(loginSchema.safeParse({ email: "a@example.com", password: "" }).success).toBe(
      false,
    );
  });
});

describe("confirmSchema", () => {
  it("accepts exactly 6 digits", () => {
    expect(confirmSchema.safeParse({ code: "123456" }).success).toBe(true);
  });

  it.each([["12345"], ["1234567"], ["12345a"], ["      "], [""]])(
    "rejects %j",
    (code) => {
      expect(confirmSchema.safeParse({ code }).success).toBe(false);
    },
  );
});
