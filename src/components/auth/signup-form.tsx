"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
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
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { FormError } from "@/components/auth/form-error";
import { useAuth } from "@/lib/auth/auth-context";
import { getAuthErrorMessage } from "@/lib/auth/auth-errors";
import { signupSchema, type SignupValues } from "@/lib/auth/auth-schemas";

export function SignupForm() {
  const router = useRouter();
  const { signup } = useAuth();
  const [submitError, setSubmitError] = useState<string | null>(null);

  const form = useForm<SignupValues>({
    resolver: zodResolver(signupSchema),
    defaultValues: { email: "", password: "" },
    // Validate password rules as the user types once they've made a first
    // attempt, so the requirements resolve live rather than only on submit.
    mode: "onTouched",
  });

  async function onSubmit(values: SignupValues) {
    setSubmitError(null);
    try {
      await signup(values.email, values.password);
      // Cognito leaves the account UNCONFIRMED and emails a 6-digit code.
      // Carry the email forward so the confirm screen doesn't ask for it again.
      router.push(`/confirm?email=${encodeURIComponent(values.email)}`);
    } catch (error) {
      setSubmitError(getAuthErrorMessage(error));
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Create an account</CardTitle>
        <CardDescription>Start planting honeytokens in your environment.</CardDescription>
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
                autoComplete="new-password"
                aria-invalid={!!form.formState.errors.password}
                {...form.register("password")}
              />
              {form.formState.errors.password ? (
                <FieldError errors={[form.formState.errors.password]} />
              ) : (
                <FieldDescription>
                  At least 8 characters, with upper and lower case, a number, and a symbol.
                </FieldDescription>
              )}
            </Field>
          </FieldGroup>
        </CardContent>

        <CardFooter className="mt-6 flex-col gap-3">
          <Button type="submit" className="w-full" disabled={form.formState.isSubmitting}>
            {form.formState.isSubmitting ? "Creating account…" : "Sign up"}
          </Button>
          <p className="text-muted-foreground text-sm">
            Already have an account?{" "}
            <Link href="/login" className="text-primary hover:underline">
              Log in
            </Link>
          </p>
        </CardFooter>
      </form>
    </Card>
  );
}
