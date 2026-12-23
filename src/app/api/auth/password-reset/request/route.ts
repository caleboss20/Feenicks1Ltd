import { requestPasswordResetRoute } from "@/server/modules/identity";

/** POST /api/auth/password-reset/request: see requestPasswordResetRoute in src/server/modules/identity/identity.routes.ts. */
export const POST = requestPasswordResetRoute;
