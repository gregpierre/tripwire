import { RequireAuth } from "@/components/auth/require-auth";
import { AppSidebar } from "@/components/dashboard/app-sidebar";
import { Separator } from "@/components/ui/separator";
import { SidebarInset, SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";

/**
 * Shell for every authenticated page.
 *
 * Two layers of gating: `proxy.ts` does a fast cookie pre-check at the edge to
 * avoid a flash of protected chrome, and `RequireAuth` below is the real
 * check against the Cognito session. The sidebar renders outside the guard so
 * the logout control stays reachable while the session is being verified.
 */
export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return (
    <SidebarProvider>
      <AppSidebar />
      <SidebarInset>
        <header className="flex h-14 shrink-0 items-center gap-2 border-b px-4">
          <SidebarTrigger className="-ml-1" />
          <Separator orientation="vertical" className="mr-2 h-4" />
          {/* Real breadcrumb/page title wiring can follow once routes have content. */}
        </header>
        <main className="flex flex-1 flex-col gap-4 p-4 md:p-6">
          <RequireAuth>{children}</RequireAuth>
        </main>
      </SidebarInset>
    </SidebarProvider>
  );
}
