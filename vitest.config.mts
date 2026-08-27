import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    // Resolves the `@/*` and `@mocks/*` aliases from tsconfig.json so tests
    // import modules by exactly the same specifiers the app does.
    tsconfigPaths: true,
  },
  test: {
    // Plain api/lib tests run in "node" (fast, no DOM needed). Component
    // tests need a real DOM, so they opt into jsdom individually with a
    // `// @vitest-environment jsdom` docblock at the top of the file.
    // (`environmentMatchGlobs`, the config-level way to do this by path, was
    // removed in Vitest 4.)
    environment: "node",
    setupFiles: ["./vitest.setup.ts"],
    include: ["src/**/*.test.{ts,tsx}"],
  },
});
