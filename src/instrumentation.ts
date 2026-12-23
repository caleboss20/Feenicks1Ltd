/**
 * Runs once when the server starts (a Next.js convention: `register` in
 * src/instrumentation.ts).
 *
 * In simple words: before serving anyone, the server checks its own settings.
 * In production, unsafe settings (such as demo mode left on) stop it from
 * starting at all. See src/server/platform/config/serverConfig.ts.
 */
export async function register() {
  // instrumentation also loads in the edge runtime; our settings check is for the Node.js server.
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { assertSafeServerConfig } = await import("@/server/platform/config/serverConfig");
  assertSafeServerConfig();
}
