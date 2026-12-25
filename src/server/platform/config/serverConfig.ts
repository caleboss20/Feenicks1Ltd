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

  return {
    appEnvironment,
    isDemoMode,
    supabase: url && publishableKey && isHttpsUrl(url) ? { url, publishableKey } : null,
    supabaseSecretKey: secretKey || null,
    trustedDeviceSecret: deviceSecretIsStrong ? deviceSecret : null,
    problems,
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
