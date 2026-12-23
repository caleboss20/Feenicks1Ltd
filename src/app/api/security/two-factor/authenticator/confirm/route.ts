import { confirmAuthenticatorRoute } from "@/server/modules/identity";

/** POST /api/security/two-factor/authenticator/confirm: see confirmAuthenticatorRoute in src/server/modules/identity/identity.routes.ts. */
export const POST = confirmAuthenticatorRoute;
