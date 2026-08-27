"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";

import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { FormError } from "@/components/auth/form-error";
import { useAuth } from "@/lib/auth/auth-context";
import { getAuthErrorMessage, isUserNotConfirmed } from "@/lib/auth/auth-errors";
import { loginSchema, type LoginValues } from "@/lib/auth/auth-schemas";

/**
 * Resolves the post-login destination from `?next=`.
 *
 * Guards against an open redirect: `?next=https://evil.example` or
 * `?next=//evil.example` would otherwise let an attacker send a phishing link
 * to *our* login page that bounces the victim to their site immediately after
 * a real, successful sign-in — which is exactly when a user's guard is down.
 * Only same-site absolute paths are allowed through.
 */
function safeNextPath(next: string | null): string {
  const fallback = "/dashboard";
  if (!next) return fallback;
  // Must start with a single "/" — rejects "https://…", "//host", and any
  // scheme-relative or protocol-prefixed form.
  if (!next.startsWith("/") || next.startsWith("//")) return fallback;
  // Backslashes are treated as slashes by some browsers ("/\evil.example").
  if (next.includes("\\")) return fallback;
  return next;
}

export function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { login } = useAuth();
  const [submitError, setSubmitError] = useState<string | null>(null);

  // Set by /confirm after a successful verification, so the user gets told
  // their account is ready rather than silently landing on a login form.
  const justConfirmed = searchParams.get("confirmed") === "1";

  const form = useForm<LoginValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: searchParams.get("email") ?? "", password: "" },
  });

  async function onSubmit(values: LoginValues) {
    setSubmitError(null);
    try {
      await login(values.email, values.password);
      router.push(safeNextPath(searchParams.get("next")));
    } catch (error) {
      // An unconfirmed account isn't a credential failure — the password was
      // fine, the email was just never verified. Route them to finish that
      // instead of showing an error they can't act on.
      if (isUserNotConfirmed(error)) {
        router.push(`/confirm?email=${encodeURIComponent(values.email)}`);
        return;
      }
      setSubmitError(getAuthErrorMessage(error));
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Log in</CardTitle>
        <CardDescription>
          {justConfirmed
            ? "Your account is verified. Log in to continue."
            : "Sign in to your TripWire dashboard."}
        </CardDescription>
      </CardHeader>

      <form onSubmit={form.handleSubmit(onSubmit)} noValidate>
        <CardContent>
          <FieldGroup>
            <FormError message={submitError} />

            <Field data-invalid={!!form.formState.errors.email}>
              <FieldLabel htmlFor="email">Email</FieldLabel>
              <Input
                id="email"
                type="email"
                autoComplete="email"
                aria-invalid={!!form.formState.errors.email}
                {...form.register("email")}
              />
              <FieldError errors={[form.formState.errors.email]} />
            </Field>

            <Field data-invalid={!!form.formState.errors.password}>
              <FieldLabel htmlFor="password">Password</FieldLabel>
              <Input
                id="password"
                type="password"
                autoComplete="current-password"
                aria-invalid={!!form.formState.errors.password}
                {...form.register("password")}
              />
              <FieldError errors={[form.formState.errors.password]} />
            </Field>
          </FieldGroup>
        </CardContent>

        <CardFooter className="mt-6 flex-col gap-3">
          <Button type="submit" className="w-full" disabled={form.formState.isSubmitting}>
            {form.formState.isSubmitting ? "Signing in…" : "Log in"}
          </Button>
          <p className="text-muted-foreground text-sm">
            Don&apos;t have an account?{" "}
            <Link href="/signup" className="text-primary hover:underline">
              Sign up
            </Link>
          </p>
        </CardFooter>
      </form>
    </Card>
  );
}
