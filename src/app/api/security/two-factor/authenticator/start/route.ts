import { startAuthenticatorRoute } from "@/server/modules/identity";

/** POST /api/security/two-factor/authenticator/start: see startAuthenticatorRoute in src/server/modules/identity/identity.routes.ts. */
export const POST = startAuthenticatorRoute;
