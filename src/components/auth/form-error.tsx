import { TriangleAlert } from "lucide-react";

import { Alert, AlertDescription } from "@/components/ui/alert";

/**
 * Submission-level error banner (as opposed to per-field validation errors).
 *
 * `role="alert"` so screen readers announce it when it appears — a failed
 * login that only changes pixels is invisible to anyone not looking at that
 * part of the screen.
 */
export function FormError({ message }: { message: string | null }) {
  if (!message) return null;

  return (
    <Alert variant="destructive" role="alert">
      <TriangleAlert />
      <AlertDescription>{message}</AlertDescription>
    </Alert>
  );
}
