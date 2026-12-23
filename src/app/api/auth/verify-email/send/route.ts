import { sendEmailCodeRoute } from "@/server/modules/identity";

/** POST /api/auth/verify-email/send: see sendEmailCodeRoute in src/server/modules/identity/identity.routes.ts. */
export const POST = sendEmailCodeRoute;
