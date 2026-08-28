"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";

import { Button, buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import {
  InputOTP,
  InputOTPGroup,
  InputOTPSlot,
} from "@/components/ui/input-otp";
import { FormError } from "@/components/auth/form-error";
import { useAuth } from "@/lib/auth/auth-context";
import { getAuthErrorMessage, isCodeExpired } from "@/lib/auth/auth-errors";
import { confirmSchema, type ConfirmValues } from "@/lib/auth/auth-schemas";

export function ConfirmForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { confirmSignup, resendCode } = useAuth();

  const email = searchParams.get("email") ?? "";
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isResending, setIsResending] = useState(false);

  const form = useForm<ConfirmValues>({
    resolver: zodResolver(confirmSchema),
    defaultValues: { code: "" },
  });

  async function onSubmit(values: ConfirmValues) {
    setSubmitError(null);
    try {
      await confirmSignup(email, values.code);
      // confirmRegistration verifies the account but does NOT sign the user
      // in — that needs the password, which we deliberately don't hold onto.
      // Send them to log in, flagged so the form can say why they're there.
      router.push(`/login?confirmed=1&email=${encodeURIComponent(email)}`);
    } catch (error) {
      setSubmitError(getAuthErrorMessage(error));
      if (isCodeExpired(error)) {
        // A wrong code is worth retyping; an expired one never will be, so
        // clear it rather than leaving dead digits in the boxes.
        form.setValue("code", "");
      }
    }
  }

  async function handleResend() {
    setSubmitError(null);
    setIsResending(true);
    try {
      await resendCode(email);
      toast.success(`New code sent to ${email}`);
      form.setValue("code", "");
    } catch (error) {
      setSubmitError(getAuthErrorMessage(error));
    } finally {
      setIsResending(false);
    }
  }

  // Landing here without an email means a bookmarked or hand-typed URL. The
  // API needs the address, and asking for it again here would be a second
  // signup form; sending them back is simpler and less confusing.
  if (!email) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Confirm your email</CardTitle>
          <CardDescription>
            We need to know which account to confirm. Start from the signup page.
          </CardDescription>
        </CardHeader>
        <CardFooter>
          <Link href="/signup" className={buttonVariants({ className: "w-full" })}>
            Go to signup
          </Link>
        </CardFooter>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Confirm your email</CardTitle>
        <CardDescription>
          We sent a 6-digit code to <span className="font-medium">{email}</span>.
        </CardDescription>
      </CardHeader>

      <form onSubmit={form.handleSubmit(onSubmit)} noValidate>
        <CardContent>
          <FieldGroup>
            <FormError message={submitError} />

            <Field data-invalid={!!form.formState.errors.code}>
              <FieldLabel htmlFor="code">Verification code</FieldLabel>
              <Controller
                control={form.control}
                name="code"
                render={({ field }) => (
                  <InputOTP
                    id="code"
                    maxLength={6}
                    value={field.value}
                    onChange={field.onChange}
                    onBlur={field.onBlur}
                    aria-label="Verification code"
                  >
                    <InputOTPGroup>
                      {[0, 1, 2, 3, 4, 5].map((i) => (
                        <InputOTPSlot key={i} index={i} />
                      ))}
                    </InputOTPGroup>
                  </InputOTP>
                )}
              />
              <FieldError errors={[form.formState.errors.code]} />
            </Field>
          </FieldGroup>
        </CardContent>

        <CardFooter className="mt-6 flex-col gap-3">
          <Button type="submit" className="w-full" disabled={form.formState.isSubmitting}>
            {form.formState.isSubmitting ? "Verifying…" : "Verify account"}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={handleResend}
            disabled={isResending}
          >
            {isResending ? "Sending…" : "Resend code"}
          </Button>
        </CardFooter>
      </form>
    </Card>
  );
}
