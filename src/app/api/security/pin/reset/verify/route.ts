import { verifyPinResetRoute } from "@/server/modules/identity";

/** POST /api/security/pin/reset/verify: see verifyPinResetRoute in src/server/modules/identity/identity.routes.ts. */
export const POST = verifyPinResetRoute;
