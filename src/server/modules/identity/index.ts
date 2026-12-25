import "server-only";

/**
 * The identity module's front door: the only things other parts of the
 * server may use (the ESLint border rule refuses any other import).
 *
 *   - the API routes, for the thin files in src/app/api/auth, /security, /account
 *   - advanceAccountStep and readStepOf, for modules that move a user on (kyc)
 *   - readMyAccount, the identity part of GET /api/me (answered by the kyc module,
 *     which adds the profile: kyc depends on identity, never the other way round)
 */
export * from "./identity.routes";
export { advanceAccountStep } from "./identity.repository";
export { readMyAccount, readStepOf } from "./identity.service";
