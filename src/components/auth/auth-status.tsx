"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { LogOut } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuth } from "@/lib/auth/auth-context";
import { isCognitoConfigured } from "@/lib/auth/cognito-config";

/** Signed-in identity plus logout, for the sidebar footer. */
export function AuthStatus() {
  const { user, isLoading, logout } = useAuth();
  const router = useRouter();
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  async function handleLogout() {
    setIsLoggingOut(true);
    try {
      await logout();
      router.replace("/login");
    } catch {
      // logout() already clears local state even when the server-side
      // globalSignOut fails, so the user IS signed out on this device. Say so
      // rather than implying they're still logged in.
      toast.error("Signed out locally, but couldn't reach the server.");
      router.replace("/login");
    } finally {
      setIsLoggingOut(false);
    }
  }

  if (!isCognitoConfigured()) {
    return (
      <p className="text-muted-foreground px-2 py-1.5 text-xs group-data-[collapsible=icon]:hidden">
        Auth not configured
      </p>
    );
  }

  if (isLoading) {
    return <Skeleton className="mx-2 my-1.5 h-8 group-data-[collapsible=icon]:hidden" />;
  }

  if (!user) return null;

  return (
    <div className="flex flex-col gap-1 group-data-[collapsible=icon]:hidden">
      <p className="text-muted-foreground truncate px-2 text-xs" title={user.email}>
        {user.email}
      </p>
      <Button
        variant="ghost"
        size="sm"
        className="justify-start"
        onClick={handleLogout}
        disabled={isLoggingOut}
      >
        <LogOut />
        {isLoggingOut ? "Signing out…" : "Log out"}
      </Button>
    </div>
  );
}
