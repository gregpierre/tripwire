"use client";

import { useState } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ThemeProvider } from "next-themes";

import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthProvider } from "@/lib/auth/auth-context";

/**
 * All client-side app providers, collected in one place so `layout.tsx` (a
 * server component) doesn't itself need "use client".
 *
 * The QueryClient is created inside useState rather than at module scope. In
 * the App Router the same module can be evaluated per-request on the server;
 * a module-scope client would leak query cache between different users'
 * requests. useState guarantees exactly one client per component instance
 * (i.e. per browser tab), created once on mount.
 */
export function AppProviders({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            // Mock data doesn't change server-side between renders, and we'd
            // rather not re-run simulateLatency() every window focus while
            // building the next several chunks.
            staleTime: 60 * 1000,
            retry: 1,
          },
        },
      }),
  );

  return (
    // `attribute="class"` is what makes next-themes toggle the `.dark` class
    // Tailwind's dark variant is configured against. Without this provider the
    // entire dark palette is unreachable — and `useTheme()` in
    // components/ui/sonner.tsx silently falls back to "system" forever.
    <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <TooltipProvider>{children}</TooltipProvider>
        </AuthProvider>
      </QueryClientProvider>
    </ThemeProvider>
  );
}
