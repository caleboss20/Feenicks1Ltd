import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

/**
 * Border rules (docs/5-code-organisation.md, section 5.7): the backend's
 * walls, checked by a tool so they hold even when people forget.
 *
 *   1. Screens never reach into server code. src/server holds secrets and the
 *      database; only API routes, the proxy and instrumentation may use it.
 *   2. Modules are entered only by their front door (index.ts):
 *      "@/server/modules/ledger" is fine, "@/server/modules/ledger/ledger.repository" is not.
 *   3. Inside a module, files don't climb out with "../" into another module.
 */
const SERVER_CODE_FOR_SCREENS = {
  regex: "^@/server(/|$)",
  message: "Screens and components must not import server code. Call the feature's …Service.ts instead.",
};
// Staff pages (server components) may use ONE server file: the door check.
const SERVER_CODE_EXCEPT_STAFF_DOOR = {
  regex: "^@/server(?!/platform/http/staffPage$)(/|$)",
  message: "Staff pages may import only @/server/platform/http/staffPage (the door check). Data comes through the feature's …Service.ts.",
};
const MODULE_BACK_DOOR = {
  regex: "^@/server/modules/[^/]+/.+",
  message: "Use the module's front door: import from \"@/server/modules/<name>\" (its index.ts) only.",
};
const CLIMBING_OUT_OF_A_MODULE = {
  regex: "^\\.\\./",
  message: "Don't climb out of a module with \"../\". Use another module's front door: \"@/server/modules/<name>\".",
};

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/server/**", "src/app/api/**", "src/app/ops/**/page.tsx", "src/proxy.ts", "src/instrumentation.ts"],
    rules: { "no-restricted-imports": ["error", { patterns: [SERVER_CODE_FOR_SCREENS] }] },
  },
  {
    files: ["src/app/ops/**/page.tsx"],
    rules: { "no-restricted-imports": ["error", { patterns: [SERVER_CODE_EXCEPT_STAFF_DOOR] }] },
  },
  {
    files: ["src/server/**/*.ts", "src/app/api/**/*.ts"],
    ignores: ["src/server/modules/**"],
    rules: { "no-restricted-imports": ["error", { patterns: [MODULE_BACK_DOOR] }] },
  },
  {
    files: ["src/server/modules/**/*.ts"],
    rules: { "no-restricted-imports": ["error", { patterns: [MODULE_BACK_DOOR, CLIMBING_OUT_OF_A_MODULE] }] },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;
