import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Builds the package once into a temporary directory for the tests of the built output (ADR-0012).
    globalSetup: ["./test/setup/build-package.ts"],
  },
});
