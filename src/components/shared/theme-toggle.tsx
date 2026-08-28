"use client";

import { useSyncExternalStore } from "react";
import { useTheme } from "next-themes";
import { Monitor, Moon, Sun } from "lucide-react";

import { cn } from "@/lib/utils";

const OPTIONS = [
  { value: "light", label: "Light", icon: Sun },
  { value: "system", label: "System", icon: Monitor },
  { value: "dark", label: "Dark", icon: Moon },
] as const;

// The resolved theme is only knowable in the browser, so the server always
// renders the same neutral state. useSyncExternalStore with a constant
// server snapshot expresses that without a setState-in-effect.
const emptySubscribe = () => () => {};

export function ThemeToggle() {
  const { theme, setTheme } = useTheme();
  const mounted = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false,
  );

  return (
    <div
      role="radiogroup"
      aria-label="Colour theme"
      className="bg-muted/60 flex items-center gap-0.5 rounded-md p-0.5 group-data-[collapsible=icon]:hidden"
    >
      {OPTIONS.map((option) => {
        // Before mount nothing is selected, so server and client HTML match.
        const isActive = mounted && theme === option.value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={isActive}
            aria-label={option.label}
            title={option.label}
            onClick={() => setTheme(option.value)}
            className={cn(
              "focus-visible:ring-ring/50 flex flex-1 items-center justify-center rounded-[5px] py-1 transition-colors focus-visible:ring-2 focus-visible:outline-none",
              isActive
                ? "bg-background text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <option.icon className="size-3.5" />
          </button>
        );
      })}
    </div>
  );
}
