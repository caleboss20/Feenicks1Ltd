import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

/**
 * Tests: `npm test`. They sit beside the code as `*.test.ts` and run in
 * plain Node (no browser), so the logic worth testing lives in pure files.
 */
export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      // The real "server-only" package throws outside Next.js's server build.
      // Tests run on the server side by definition, so it's replaced by an empty module.
      "server-only": fileURLToPath(new URL("./src/server/testing/serverOnlyStub.ts", import.meta.url)),
    },
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
  },
});
