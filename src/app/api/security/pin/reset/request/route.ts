import { requestPinResetRoute } from "@/server/modules/identity";

/** POST /api/security/pin/reset/request: see requestPinResetRoute in src/server/modules/identity/identity.routes.ts. */
export const POST = requestPinResetRoute;
