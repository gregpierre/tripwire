import { redirect } from "next/navigation";

/**
 * No marketing/landing page yet — TripWire's audience for now is "us, in a
 * demo." `/` just forwards to the dashboard. Once auth lands in chunk 7,
 * `proxy.ts` will send unauthenticated visitors to /login before they ever
 * see this redirect fire.
 */
export default function RootPage() {
  redirect("/dashboard");
}
