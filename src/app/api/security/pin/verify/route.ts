import { verifyPinRoute } from "@/server/modules/identity";

/** POST /api/security/pin/verify: see verifyPinRoute in src/server/modules/identity/identity.routes.ts. */
export const POST = verifyPinRoute;
