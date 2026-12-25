import "server-only";

/**
 * The shape of every answer our API sends, and the helpers that build it.
 *
 * In simple words: every route answers in one of two ways, so the app's
 * service files can handle every answer the same way, exactly as they do
 * today in demo mode:
 *
 *   it worked        { ok: true, ...data }                 e.g. { ok: true, withdrawal: {…} }
 *   it didn't        { ok: false, message, reference? }    e.g. { ok: false, message: "Enter at least GH₵ 1." }
 *
 * `message` is always plain, calm English that is safe to show on screen.
 * It never contains internal details (database errors, stack traces, keys):
 * those go only to our logs, linked by `reference` (OWASP A10, A02).
 */

export type ApiSuccess<Data extends object> = { ok: true } & Data;
/** `field`: the form field the problem is about (e.g. "phone"), so the screen can show it there. */
export type ApiFailure = { ok: false; message: string; reference?: string; field?: string };
export type ApiAnswer<Data extends object> = ApiSuccess<Data> | ApiFailure;

/**
 * A failure we expect and explain to the user: wrong input, not logged in,
 * too many tries, a rule not met. Throw it anywhere inside a route and
 * secureRoute turns it into the right answer.
 */
export class ExpectedProblem extends Error {
  constructor(
    /** The HTTP status code, e.g. 400 bad input, 401 not logged in, 429 too many tries. */
    readonly status: number,
    /** Shown to the user as it is, so it must be plain and safe. */
    readonly userMessage: string,
    /** The form field it is about, if any (e.g. "phone"). */
    readonly field?: string,
  ) {
    super(userMessage);
    this.name = "ExpectedProblem";
  }
}

/** The messages used by more than one route, so the wording stays the same everywhere. */
export const COMMON_MESSAGES = {
  notLoggedIn: "Please log in again, then try once more.",
  tooManyTries: "Too many tries. Please wait a moment, then try again.",
  badInput: "Some details aren't right. Check them and try again.",
  notAvailable: "This isn't available yet. Please try again later.",
  somethingWentWrong: "Something went wrong. Please try again in a moment.",
  notFromOurApp: "This request didn't come from the Feenicks1 app.",
  twoStepNeeded: "Please confirm it's you with your two-step code, then try again.",
  pinNeeded: "Please enter your PIN, then try again.",
  staffOnly: "You don't have access to this.",
  staffSessionEnded: "Your staff session has ended. Please log in again.",
  photoNotAccepted: "We couldn't use that photo. Take it again as a JPEG or PNG under 3 MB.",
} as const;

/** HTTP status codes used by our routes, named so the code reads clearly. */
export const HTTP_STATUS = {
  ok: 200,
  created: 201,
  accepted: 202,
  badRequest: 400,
  unauthorized: 401,
  forbidden: 403,
  notFound: 404,
  conflict: 409,
  payloadTooLarge: 413,
  unsupportedMediaType: 415,
  tooManyRequests: 429,
  internalError: 500,
  serviceUnavailable: 503,
} as const;

/**
 * Every answer carries these headers. `no-store` stops browsers and shared
 * caches keeping copies of private data such as balances (OWASP A02).
 */
const ANSWER_HEADERS = {
  "Cache-Control": "no-store",
  "Content-Type": "application/json; charset=utf-8",
} as const;

export function answerSuccess<Data extends object>(data: Data, status: number = HTTP_STATUS.ok): Response {
  return new Response(JSON.stringify({ ok: true, ...data }), { status, headers: ANSWER_HEADERS });
}

export function answerFailure(status: number, message: string, reference?: string, field?: string): Response {
  const body: ApiFailure = { ok: false, message, ...(reference ? { reference } : {}), ...(field ? { field } : {}) };
  return new Response(JSON.stringify(body), { status, headers: ANSWER_HEADERS });
}

/** Characters for references: no 0/O or 1/I/L, so a user can read one out to support without mistakes. */
const REFERENCE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
const REFERENCE_LENGTH = 8;

/** A short, random reference such as "K7Q2M9XD" that links a user's error message to our logs. */
export function newReference(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(REFERENCE_LENGTH));
  return Array.from(bytes, (byte) => REFERENCE_ALPHABET[byte % REFERENCE_ALPHABET.length]).join("");
}
