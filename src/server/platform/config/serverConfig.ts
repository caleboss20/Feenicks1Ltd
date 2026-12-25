import "server-only";

/**
 * Server settings: reads the environment variables the backend needs, checks
 * them, and refuses combinations that would be unsafe.
 *
 * In simple words: before the server does anything, it looks at its settings
 * (which copy of the app this is, whether demo mode is on, the Supabase keys)
 * and stops straight away if something is dangerous, such as demo mode left
 * on in production, where any code would be accepted.
 *
 * Which copy of the app this is comes from APP_ENV, not NODE_ENV:
 *   - NODE_ENV is "production" for EVERY built copy, including the public
 *     demo on Vercel, so it can't tell the real app from the demo.
 *   - APP_ENV is set by us: "local" (a developer's computer, the default),
 *     "staging" (the team's test copy) or "production" (real customers).
 *
 * This file is pure: it takes the variables as an argument and never reads
 * secrets into the browser. `readServerConfig()` (below) is the only place
 * that reads `process.env`.
 *
 * Must never: log or return secret values. Problems name the variable, never
 * its value.
 */

export const APP_ENVIRONMENTS = ["local", "staging", "production"] as const;
export type AppEnvironment = (typeof APP_ENVIRONMENTS)[number];

/** The variables this file reads. All optional: missing ones are reported, not crashed on. */
export type ServerEnvironmentVariables = {
  APP_ENV?: string;
  NEXT_PUBLIC_DEMO_MODE?: string;
  NEXT_PUBLIC_SUPABASE_URL?: string;
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?: string;
  SUPABASE_SECRET_KEY?: string;
  TRUSTED_DEVICE_SECRET?: string;
  NEXT_PUBLIC_SITE_URL?: string;
  KYC_PROVIDER?: string;
  SMILE_ID_PARTNER_ID?: string;
  SMILE_ID_API_KEY?: string;
  SMILE_ID_ENV?: string;
};

/**
 * Smile ID (decision 17). Server-only: the API key never reaches the phone.
 * The phone only ever gets a short-lived token made from it.
 */
export type SmileIdSettings = {
  partnerId: string;
  apiKey: string;
  environment: "sandbox" | "production";
  /** Where Smile ID sends results: our webhook, always https and public. */
  callbackUrl: string;
  /** The privacy notice the customer agrees to before the camera opens. */
  privacyPolicyUrl: string;
};

export type ServerConfig = {
  appEnvironment: AppEnvironment;
  /** Same switch as the frontend's src/config/demoMode.ts: on unless it says "false". */
  isDemoMode: boolean;
  /** Null until the project's URL and publishable key are both set. */
  supabase: { url: string; publishableKey: string } | null;
  /** Null until the secret key is set. Server-only: it skips row-level security. */
  supabaseSecretKey: string | null;
  /**
   * Signs the "remember this device" cookie (two-step login). Server-only.
   * Null while not set or too short: then no device is remembered (fail closed).
   */
  trustedDeviceSecret: string | null;
  /**
   * Who checks IDs: "manual" (a kyc_reviewer, the default) or "smileid".
   * Smile ID asked for but not fully set up → "manual" (fail closed), with a problem.
   */
  kycProvider: "manual" | "smileid";
  /** Set only when kycProvider is "smileid". */
  smileId: SmileIdSettings | null;
  /** Unsafe settings found, in plain words. The server refuses to start in production if any exist. */
  problems: string[];
};

/** The publishable key's prefix (Supabase's newer key format). A secret key here would be a leak. */
const PUBLISHABLE_KEY_PREFIX = "sb_publishable_";
const SECRET_KEY_PREFIX = "sb_secret_";

/**
 * The trusted-device secret must be long and random: at least 32 characters
 * (e.g. `openssl rand -base64 48`). A short one could be guessed, and then
 * anyone could forge a "remembered device" and skip two-step (OWASP A04).
 */
export const TRUSTED_DEVICE_SECRET_MIN_LENGTH = 32;

/** Reads and checks the settings. Pure, so it can be tested with any set of variables. */
export function parseServerConfig(variables: ServerEnvironmentVariables): ServerConfig {
  const problems: string[] = [];

  const appEnvironment = parseAppEnvironment(variables.APP_ENV, problems);
  // Matches the frontend exactly (src/config/demoMode.ts), so both sides always agree.
  const isDemoMode = variables.NEXT_PUBLIC_DEMO_MODE !== "false";

  const url = variables.NEXT_PUBLIC_SUPABASE_URL?.trim() || "";
  const publishableKey = variables.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() || "";
  const secretKey = variables.SUPABASE_SECRET_KEY?.trim() || "";
  const deviceSecret = variables.TRUSTED_DEVICE_SECRET?.trim() || "";
  const deviceSecretIsStrong = deviceSecret.length >= TRUSTED_DEVICE_SECRET_MIN_LENGTH;

  if (url && !isHttpsUrl(url)) {
    problems.push("NEXT_PUBLIC_SUPABASE_URL must be an https:// address.");
  }
  // A secret key in a NEXT_PUBLIC_ variable would be sent to every phone.
  if (publishableKey.startsWith(SECRET_KEY_PREFIX)) {
    problems.push(
      "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY holds a SECRET key. Replace it with the publishable key and rotate the secret key in Supabase now.",
    );
  } else if (publishableKey && !publishableKey.startsWith(PUBLISHABLE_KEY_PREFIX)) {
    problems.push("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY should start with sb_publishable_.");
  }
  if (secretKey && !secretKey.startsWith(SECRET_KEY_PREFIX)) {
    problems.push("SUPABASE_SECRET_KEY should start with sb_secret_.");
  }

  if (deviceSecret && !deviceSecretIsStrong) {
    problems.push(
      `TRUSTED_DEVICE_SECRET must be at least ${TRUSTED_DEVICE_SECRET_MIN_LENGTH} random characters. Until then no device is remembered.`,
    );
  }

  if (appEnvironment === "production") {
    if (isDemoMode) {
      problems.push(
        "Demo mode is on in production: any verification code would be accepted. Set NEXT_PUBLIC_DEMO_MODE=false.",
      );
    }
    if (!url || !publishableKey) problems.push("Production needs NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY.");
    if (!secretKey) problems.push("Production needs SUPABASE_SECRET_KEY.");
    if (!deviceSecret) problems.push("Production needs TRUSTED_DEVICE_SECRET.");
  }

  const smileId = parseSmileId(variables, appEnvironment, problems);

  return {
    appEnvironment,
    isDemoMode,
    kycProvider: smileId ? "smileid" : "manual",
    smileId,
    supabase: url && publishableKey && isHttpsUrl(url) ? { url, publishableKey } : null,
    supabaseSecretKey: secretKey || null,
    trustedDeviceSecret: deviceSecretIsStrong ? deviceSecret : null,
    problems,
  };
}

/** The address of our Smile ID webhook (src/app/api/webhooks/smile-id). */
export const SMILE_ID_WEBHOOK_PATH = "/api/webhooks/smile-id";

/**
 * Smile ID settings, only when KYC_PROVIDER=smileid. Anything missing or
 * unsafe → null (staff review keeps working) and a problem in plain words.
 */
function parseSmileId(
  variables: ServerEnvironmentVariables,
  appEnvironment: AppEnvironment,
  problems: string[],
): SmileIdSettings | null {
  const provider = variables.KYC_PROVIDER?.trim().toLowerCase() || "manual";
  if (provider === "manual") return null;
  if (provider !== "smileid") {
    problems.push("KYC_PROVIDER must be manual or smileid. Until then every ID check goes to staff.");
    return null;
  }

  const partnerId = variables.SMILE_ID_PARTNER_ID?.trim() || "";
  const apiKey = variables.SMILE_ID_API_KEY?.trim() || "";
  const environment = variables.SMILE_ID_ENV?.trim().toLowerCase() || "sandbox";
  const siteUrl = variables.NEXT_PUBLIC_SITE_URL?.trim().replace(/\/+$/, "") || "";
  const before = problems.length;

  // Smile ID's own rule: numeric, no leading zero.
  if (!/^[1-9]\d*$/.test(partnerId)) problems.push("SMILE_ID_PARTNER_ID must be your Smile ID partner number.");
  if (apiKey.length < 16) problems.push("SMILE_ID_API_KEY is missing or too short.");
  if (environment !== "sandbox" && environment !== "production") {
    problems.push("SMILE_ID_ENV must be sandbox or production.");
  }
  // Real customers must never be sent to the test system, and test keys can't check real people.
  if (appEnvironment === "production" && environment !== "production") {
    problems.push("Production must use SMILE_ID_ENV=production.");
  }
  // Smile ID only calls https addresses that are reachable from the internet.
  if (!isHttpsUrl(siteUrl)) {
    problems.push("Smile ID needs NEXT_PUBLIC_SITE_URL to be the site's public https:// address (for its results and our privacy notice).");
  }
  if (problems.length > before) {
    problems.push("Smile ID is switched off until these are fixed: every ID check goes to staff.");
    return null;
  }

  return {
    partnerId,
    apiKey,
    environment: environment as SmileIdSettings["environment"],
    callbackUrl: `${siteUrl}${SMILE_ID_WEBHOOK_PATH}`,
    privacyPolicyUrl: `${siteUrl}/legal/privacy`,
  };
}

function parseAppEnvironment(value: string | undefined, problems: string[]): AppEnvironment {
  const cleaned = value?.trim().toLowerCase();
  if (!cleaned) return "local";
  if ((APP_ENVIRONMENTS as readonly string[]).includes(cleaned)) return cleaned as AppEnvironment;
  problems.push(`APP_ENV must be one of: ${APP_ENVIRONMENTS.join(", ")}.`);
  // Unknown value: treat it as production, the strictest choice (fail closed).
  return "production";
}

function isHttpsUrl(value: string): boolean {
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}

/** The settings of this running server, read once. */
export function readServerConfig(): ServerConfig {
  return parseServerConfig({
    APP_ENV: process.env.APP_ENV,
    NEXT_PUBLIC_DEMO_MODE: process.env.NEXT_PUBLIC_DEMO_MODE,
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    SUPABASE_SECRET_KEY: process.env.SUPABASE_SECRET_KEY,
    TRUSTED_DEVICE_SECRET: process.env.TRUSTED_DEVICE_SECRET,
    NEXT_PUBLIC_SITE_URL: process.env.NEXT_PUBLIC_SITE_URL,
    KYC_PROVIDER: process.env.KYC_PROVIDER,
    SMILE_ID_PARTNER_ID: process.env.SMILE_ID_PARTNER_ID,
    SMILE_ID_API_KEY: process.env.SMILE_ID_API_KEY,
    SMILE_ID_ENV: process.env.SMILE_ID_ENV,
  });
}

/**
 * Called once when the server starts (src/instrumentation.ts).
 * Production: any problem stops the server, so an unsafe copy never serves anyone.
 * Local and staging: problems are printed as warnings so developers can keep working.
 */
export function assertSafeServerConfig(config: ServerConfig = readServerConfig()): void {
  if (config.problems.length === 0) return;
  const report = `Feenicks1 server settings:\n  - ${config.problems.join("\n  - ")}`;
  if (config.appEnvironment === "production") {
    throw new Error(`${report}\nThe server will not start until these are fixed.`);
  }
  console.warn(report);
}
