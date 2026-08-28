"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { LayoutDashboard, Radar, ShieldPlus } from "lucide-react";

import { AuthStatus } from "@/components/auth/auth-status";
import { ThemeToggle } from "@/components/shared/theme-toggle";
import { MockUserSwitcher } from "@/components/dashboard/mock-user-switcher";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar";

const NAV_ITEMS = [
  { title: "Dashboard", url: "/dashboard", icon: LayoutDashboard },
  { title: "Deploy a Honeytoken", url: "/deploy", icon: ShieldPlus },
  { title: "Event Feed", url: "/events", icon: Radar },
] as const;

export function AppSidebar() {
  const pathname = usePathname();

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader>
        <div className="flex items-center gap-2.5 px-2 py-2">
          {/* The mark: a radar sweep ringed by the signal colour — the
              product is "something is watching", and the logo says it. */}
          <div className="relative flex size-7 shrink-0 items-center justify-center">
            <span
              aria-hidden
              className="border-signal/30 absolute inset-0 rounded-full border"
            />
            <span
              aria-hidden
              className="bg-signal-muted absolute inset-[3px] rounded-full"
            />
            <Radar className="text-signal relative size-3.5" />
          </div>
          <span className="flex flex-col group-data-[collapsible=icon]:hidden">
            <span className="text-[13px] leading-none font-semibold tracking-tight">
              TripWire
            </span>
            <span className="text-muted-foreground font-mono text-[10px] leading-none tracking-[0.12em] uppercase">
              Detection
            </span>
          </span>
        </div>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel className="eyebrow">Honeytokens</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {NAV_ITEMS.map((item) => {
                // /tokens/[id] detail pages fall under the Dashboard section.
                const isActive =
                  pathname === item.url ||
                  (item.url === "/dashboard" && pathname.startsWith("/tokens/"));

                return (
                  <SidebarMenuItem key={item.url}>
                    {/*
                      Base UI's composition pattern: `render` supplies the
                      element to render as (here, next/link's <Link>), and
                      SidebarMenuButton merges its own props/className onto
                      it. This replaces the Radix `asChild`+Slot pattern used
                      by the classic shadcn sidebar.
                    */}
                    <SidebarMenuButton
                      render={<Link href={item.url} />}
                      isActive={isActive}
                      tooltip={item.title}
                    >
                      <item.icon />
                      <span>{item.title}</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                );
              })}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter className="gap-2">
        <MockUserSwitcher />
        <ThemeToggle />
        <AuthStatus />
      </SidebarFooter>
    </Sidebar>
  );
}
