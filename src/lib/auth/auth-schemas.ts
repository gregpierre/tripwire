import { z } from "zod";

/**
 * Client-side validation for the auth forms.
 *
 * This is a UX layer, not a security control — it catches typos before a
 * pointless network round trip. Cognito enforces the real rules server-side,
 * which is what actually matters; a user can bypass anything here by editing
 * the request. The password rules below mirror the pool's configured policy so
 * the two agree, but Cognito remains the authority (and its
 * InvalidPasswordException is mapped to a readable message in auth-errors.ts
 * for the cases where they ever drift).
 */

export const emailSchema = z
  .string()
  .min(1, "Enter your email address.")
  .email("That doesn't look like a valid email address.");

/** Mirrors the Cognito pool's default password policy — see docs/cognito-setup.md. */
export const passwordSchema = z
  .string()
  .min(8, "Use at least 8 characters.")
  .regex(/[a-z]/, "Include a lowercase letter.")
  .regex(/[A-Z]/, "Include an uppercase letter.")
  .regex(/[0-9]/, "Include a number.")
  .regex(/[^A-Za-z0-9]/, "Include a symbol.");

export const loginSchema = z.object({
  email: emailSchema,
  // Deliberately NOT passwordSchema. Applying the policy on login would tell
  // an attacker which of their guesses are even policy-valid, and would lock
  // out any existing account whose password predates a policy change. The
  // only correct check on login is "did Cognito accept it".
  password: z.string().min(1, "Enter your password."),
});

export const signupSchema = z.object({
  email: emailSchema,
  password: passwordSchema,
});

export const confirmSchema = z.object({
  code: z
    .string()
    .length(6, "The code is 6 digits.")
    .regex(/^\d+$/, "The code is 6 digits."),
});

export type LoginValues = z.infer<typeof loginSchema>;
export type SignupValues = z.infer<typeof signupSchema>;
export type ConfirmValues = z.infer<typeof confirmSchema>;
