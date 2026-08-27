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

// In Vitest's jsdom environment `window === globalThis`, so `window.localStorage`
// resolves to Node 26's *experimental* global localStorage rather than jsdom's
// implementation — and that global is undefined unless node is started with
// --localstorage-file, emitting an ExperimentalWarning on access.
//
// The app tolerates this (every access is guarded and wrapped in try/catch, as
// it must be for private-mode browsers), but tolerating it means the
// persistence path would never actually be exercised by a test. A minimal
// in-memory Storage makes it real and deterministic.
// Defined unconditionally rather than behind an `if (!window.localStorage)`
// check, because *reading* that property is itself what invokes Node's getter
// and emits the warning.
if (typeof window !== "undefined") {
  const store = new Map<string, string>();

  const memoryStorage: Storage = {
    get length() {
      return store.size;
    },
    key: (index) => [...store.keys()][index] ?? null,
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => void store.set(key, String(value)),
    removeItem: (key) => void store.delete(key),
    clear: () => store.clear(),
  };

  Object.defineProperty(window, "localStorage", {
    value: memoryStorage,
    configurable: true,
  });
}
