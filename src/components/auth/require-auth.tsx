"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";

import { Skeleton } from "@/components/ui/skeleton";
import { useAuth } from "@/lib/auth/auth-context";
import { isCognitoConfigured } from "@/lib/auth/cognito-config";

/**
 * The real client-side auth gate for dashboard routes.
 *
 * `proxy.ts` does a fast cookie pre-check to avoid a flash of protected
 * chrome, but the cookie is forgeable and carries nothing. This component is
 * what actually asks "is there a valid Cognito session?" — including
 * refreshing it if the tokens went stale — and it's what clears the marker
 * cookie when the answer is no, which is how a stale cookie self-heals.
 */
export function RequireAuth({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, isLoading } = useAuth();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    // With Cognito unconfigured there is no session to check and no login
    // that could succeed, so gating would lock the app shut. Let it through:
    // the data layer is mocked anyway, and docs/cognito-setup.md covers
    // wiring it up.
    if (!isCognitoConfigured()) return;
    if (isLoading || isAuthenticated) return;

    const next = pathname && pathname !== "/dashboard" ? `?next=${encodeURIComponent(pathname)}` : "";
    router.replace(`/login${next}`);
  }, [isAuthenticated, isLoading, pathname, router]);

  if (!isCognitoConfigured()) return <>{children}</>;

  // Render the skeleton both while checking and after deciding to redirect,
  // so protected content never appears even for a frame.
  if (isLoading || !isAuthenticated) {
    return (
      <div className="flex flex-col gap-4">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-64 rounded-xl" />
      </div>
    );
  }

  return <>{children}</>;
}
