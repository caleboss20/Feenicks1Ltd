import "server-only";

/**
 * The identity module's front door: the only things other parts of the
 * server may use (the ESLint border rule refuses any other import).
 *
 *   - the API routes, for the thin files in src/app/api/auth, /security, /account
 *   - advanceAccountStep, for modules that move a user on (kyc, build step 3)
 */
export * from "./identity.routes";
export { advanceAccountStep } from "./identity.repository";
