import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

// Not using `test.globals: true`, so React Testing Library's automatic
// afterEach cleanup (which only self-registers when it finds `afterEach` on
// the global scope) never fires on its own. Without this, component tests in
// the same file leak DOM nodes into each other via shared jsdom `document`.
// Safe for plain (non-component) tests too: cleanup() only touches containers
// that render() actually registered, so it's a no-op when nothing rendered.
afterEach(() => {
  cleanup();
});

// jsdom doesn't implement elementFromPoint, and `input-otp` calls it from a
// timer to position its fake caret. That throws *after* the test that
// triggered it has finished, so it surfaces as an unhandled error rather than
// a failure — which Vitest correctly warns can mask real problems.
//
// Returning null is honest here: jsdom has no layout engine, so nothing is
// genuinely at any coordinate. input-otp treats null as "no element" and
// skips the caret work.
if (typeof document !== "undefined" && !document.elementFromPoint) {
  document.elementFromPoint = () => null;
}
