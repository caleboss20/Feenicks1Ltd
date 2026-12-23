import { completePasswordResetRoute } from "@/server/modules/identity";

/** POST /api/auth/password-reset/complete: see completePasswordResetRoute in src/server/modules/identity/identity.routes.ts. */
export const POST = completePasswordResetRoute;
