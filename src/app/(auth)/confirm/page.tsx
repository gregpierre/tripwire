import { Suspense } from "react";

import { ConfirmForm } from "@/components/auth/confirm-form";
import { Skeleton } from "@/components/ui/skeleton";

// ConfirmForm reads ?email from useSearchParams — see the note in login/page.tsx.
export default function ConfirmPage() {
  return (
    <Suspense fallback={<Skeleton className="h-[380px] rounded-xl" />}>
      <ConfirmForm />
    </Suspense>
  );
}
