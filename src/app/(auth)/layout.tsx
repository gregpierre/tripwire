import { Radar } from "lucide-react";

/** Unauthenticated shell: centered card, no sidebar. Forms fill in during chunk 7. */
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="bg-muted/30 flex min-h-full flex-1 flex-col items-center justify-center gap-6 p-6">
      <div className="flex items-center gap-2 text-sm font-semibold">
        <div className="bg-primary text-primary-foreground flex size-7 items-center justify-center rounded-md">
          <Radar className="size-4" />
        </div>
        TripWire
      </div>
      <div className="w-full max-w-sm">{children}</div>
    </div>
  );
}
