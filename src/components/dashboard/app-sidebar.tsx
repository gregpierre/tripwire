"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { LayoutDashboard, Radar, ShieldPlus } from "lucide-react";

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
        <div className="flex items-center gap-2 px-2 py-1.5">
          <div className="bg-primary text-primary-foreground flex size-7 shrink-0 items-center justify-center rounded-md">
            <Radar className="size-4" />
          </div>
          <span className="text-sm font-semibold group-data-[collapsible=icon]:hidden">
            TripWire
          </span>
        </div>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>Honeytokens</SidebarGroupLabel>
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
      <SidebarFooter>
        {/* Real account info + logout replaces this in chunk 7 (Cognito auth). */}
        <div className="text-muted-foreground px-2 py-1.5 text-xs group-data-[collapsible=icon]:hidden">
          Signed in as demo user
        </div>
      </SidebarFooter>
    </Sidebar>
  );
}
