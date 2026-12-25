import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Keeps the API docs honest (docs/api/).
 *
 * In simple words: every route file in src/app/api must be written up in
 * docs/api/openapi.yaml AND on a readable page in docs/api/, and nothing may
 * be written up that doesn't exist. A route added without docs fails `npm test`.
 */

const ROOT = process.cwd();
const API_FOLDER = join(ROOT, "src", "app", "api");
const DOCS_FOLDER = join(ROOT, "docs", "api");
const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;

function routeFiles(folder: string): string[] {
  return readdirSync(folder).flatMap((name) => {
    const path = join(folder, name);
    if (statSync(path).isDirectory()) return routeFiles(path);
    return name === "route.ts" ? [path] : [];
  });
}

/** "src/app/api/ops/kyc/[id]/route.ts" → "/api/ops/kyc/{id}" */
function pathOf(file: string): string {
  const folder = relative(join(ROOT, "src", "app"), file).split(sep).slice(0, -1);
  return "/" + folder.map((part) => part.replace(/^\[(.+)\]$/, "{$1}")).join("/");
}

/** What the code serves: "POST /api/auth/login", … */
function codeOperations(): string[] {
  return routeFiles(API_FOLDER).flatMap((file) => {
    const source = readFileSync(file, "utf8");
    return METHODS.filter((method) => new RegExp(`export const ${method}\\b`).test(source)).map(
      (method) => `${method} ${pathOf(file)}`,
    );
  });
}

/** What openapi.yaml documents. Paths sit at 2 spaces, methods at 4 (the file's own layout). */
function specOperations(): string[] {
  const operations: string[] = [];
  let currentPath: string | null = null;
  for (const line of readFileSync(join(DOCS_FOLDER, "openapi.yaml"), "utf8").split(/\r?\n/)) {
    const path = /^ {2}(\/api\/\S*):\s*$/.exec(line);
    if (path) currentPath = path[1];
    else if (/^\S/.test(line)) currentPath = null;
    const method = /^ {4}(get|post|put|patch|delete):\s*$/.exec(line);
    if (method && currentPath) operations.push(`${method[1].toUpperCase()} ${currentPath}`);
  }
  return operations;
}

const readablePages = () =>
  readdirSync(DOCS_FOLDER)
    .filter((name) => name.endsWith(".md") && name !== "README.md")
    .map((name) => readFileSync(join(DOCS_FOLDER, name), "utf8"))
    .join("\n");

describe("API docs match the routes", () => {
  const inCode = codeOperations().sort();

  it("finds the routes (the check itself works)", () => {
    expect(inCode.length).toBeGreaterThan(20);
    expect(inCode).toContain("GET /api/me");
  });

  it("documents every route in openapi.yaml, and nothing extra", () => {
    expect(specOperations().sort()).toEqual(inCode);
  });

  it("writes up every route on a readable page in docs/api/", () => {
    const pages = readablePages();
    const missing = inCode.filter((operation) => operation !== "GET /api/health" && !pages.includes(`\`${operation}`));
    expect(missing).toEqual([]);
  });
});
