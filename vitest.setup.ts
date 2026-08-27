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
