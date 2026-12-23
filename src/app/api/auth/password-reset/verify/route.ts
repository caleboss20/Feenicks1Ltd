import { verifyPasswordResetRoute } from "@/server/modules/identity";

/** POST /api/auth/password-reset/verify: see verifyPasswordResetRoute in src/server/modules/identity/identity.routes.ts. */
export const POST = verifyPasswordResetRoute;
