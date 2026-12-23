import { answerSuccess } from "@/server/platform/http/apiAnswer";
import { secureRoute } from "@/server/platform/http/secureRouteLive";
import { readServerConfig } from "@/server/platform/config/serverConfig";

/**
 * GET /api/health: "is the server up?", for us and for uptime monitors.
 *
 * Public on purpose, so it says as little as possible: that the server
 * answers, and whether the backend is connected yet. Never keys, versions,
 * or which environment this is (OWASP A02: don't help attackers map us).
 */
export const GET = secureRoute({
  name: "health",
  auth: "none",
  handle: async () => {
    const { supabase } = readServerConfig();
    return answerSuccess({ status: "up", backend: supabase ? "connected" : "not-configured" });
  },
});
