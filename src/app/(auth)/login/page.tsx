import { Suspense } from "react";

import { LoginForm } from "@/components/auth/login-form";
import { Skeleton } from "@/components/ui/skeleton";

// LoginForm reads useSearchParams (?confirmed, ?email), which needs a Suspense
// boundary in the App Router — without one the whole route opts out of static
// rendering.
export default function LoginPage() {
  return (
    <Suspense fallback={<Skeleton className="h-[420px] rounded-xl" />}>
      <LoginForm />
    </Suspense>
  );
}
