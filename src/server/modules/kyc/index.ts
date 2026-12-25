import "server-only";

/**
 * The kyc module's front door: the only things other parts of the server may
 * use (the ESLint border rule refuses any other import).
 *
 *   - the API routes, for the thin files in src/app/api/kyc, /profile,
 *     /investor-profile, /me and /ops/kyc
 *
 * kyc depends on identity (the account step), never the other way round.
 */
export * from "./kyc.routes";
