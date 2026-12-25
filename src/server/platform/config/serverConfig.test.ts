import { describe, expect, it, vi } from "vitest";
import { assertSafeServerConfig, parseServerConfig } from "./serverConfig";

const URL = "https://abcdxyz.supabase.co";
const PUBLISHABLE = "sb_publishable_example";
const SECRET = "sb_secret_example";
const DEVICE_SECRET = "d".repeat(48);

describe("parseServerConfig", () => {
  it("defaults to a local copy with demo mode on and no backend", () => {
    const config = parseServerConfig({});
    expect(config.appEnvironment).toBe("local");
    expect(config.isDemoMode).toBe(true);
    expect(config.supabase).toBeNull();
    expect(config.problems).toEqual([]);
  });

  it("turns demo mode off only for the exact word false, like the frontend", () => {
    expect(parseServerConfig({ NEXT_PUBLIC_DEMO_MODE: "false" }).isDemoMode).toBe(false);
    expect(parseServerConfig({ NEXT_PUBLIC_DEMO_MODE: "no" }).isDemoMode).toBe(true);
  });

  it("connects Supabase only when both the URL and the publishable key are set", () => {
    expect(parseServerConfig({ NEXT_PUBLIC_SUPABASE_URL: URL }).supabase).toBeNull();
    expect(
      parseServerConfig({ NEXT_PUBLIC_SUPABASE_URL: URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: PUBLISHABLE }).supabase,
    ).toEqual({ url: URL, publishableKey: PUBLISHABLE });
  });

  it("refuses demo mode in production", () => {
    const config = parseServerConfig({
      APP_ENV: "production",
      NEXT_PUBLIC_SUPABASE_URL: URL,
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: PUBLISHABLE,
      SUPABASE_SECRET_KEY: SECRET,
    });
    expect(config.problems.some((problem) => problem.includes("Demo mode is on in production"))).toBe(true);
  });

  it("accepts a complete, safe production setup", () => {
    const config = parseServerConfig({
      APP_ENV: "production",
      NEXT_PUBLIC_DEMO_MODE: "false",
      NEXT_PUBLIC_SUPABASE_URL: URL,
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: PUBLISHABLE,
      SUPABASE_SECRET_KEY: SECRET,
      TRUSTED_DEVICE_SECRET: DEVICE_SECRET,
    });
    expect(config.problems).toEqual([]);
    expect(config.trustedDeviceSecret).toBe(DEVICE_SECRET);
  });

  it("needs a trusted-device secret in production, and refuses a short one anywhere", () => {
    const production = parseServerConfig({ APP_ENV: "production", NEXT_PUBLIC_DEMO_MODE: "false" });
    expect(production.problems).toContain("Production needs TRUSTED_DEVICE_SECRET.");

    const short = parseServerConfig({ TRUSTED_DEVICE_SECRET: "too-short" });
    expect(short.trustedDeviceSecret).toBeNull(); // no device is remembered: fail closed
    expect(short.problems.some((problem) => problem.includes("TRUSTED_DEVICE_SECRET"))).toBe(true);
    expect(short.problems.join(" ")).not.toContain("too-short");
  });

  it("catches a secret key pasted into the public variable", () => {
    const config = parseServerConfig({ NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: SECRET });
    expect(config.problems[0]).toContain("holds a SECRET key");
  });

  it("refuses a non-https Supabase address", () => {
    const config = parseServerConfig({
      NEXT_PUBLIC_SUPABASE_URL: "http://abcdxyz.supabase.co",
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: PUBLISHABLE,
    });
    expect(config.supabase).toBeNull();
    expect(config.problems[0]).toContain("https://");
  });

  it("treats an unknown APP_ENV as production, the strictest choice", () => {
    const config = parseServerConfig({ APP_ENV: "prod" });
    expect(config.appEnvironment).toBe("production");
    expect(config.problems[0]).toContain("APP_ENV must be one of");
  });

  it("never puts a key's value in a problem message", () => {
    const config = parseServerConfig({ NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: SECRET, APP_ENV: "production" });
    for (const problem of config.problems) expect(problem).not.toContain(SECRET);
  });
});

describe("assertSafeServerConfig", () => {
  it("stops a production server that has problems", () => {
    expect(() => assertSafeServerConfig(parseServerConfig({ APP_ENV: "production" }))).toThrow(/will not start/);
  });

  it("only warns on a local copy", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(() => assertSafeServerConfig(parseServerConfig({ APP_ENV: "local", NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "wrong" }))).not.toThrow();
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });
});

describe("Smile ID settings (decision 17)", () => {
  const smile = {
    KYC_PROVIDER: "smileid",
    SMILE_ID_PARTNER_ID: "2290",
    SMILE_ID_API_KEY: "k".repeat(40),
    NEXT_PUBLIC_SITE_URL: "https://feenicks1.example/",
  };

  it("stays on staff review unless asked", () => {
    const config = parseServerConfig({});
    expect(config.kycProvider).toBe("manual");
    expect(config.smileId).toBeNull();
  });

  it("turns on with complete settings, sandbox by default", () => {
    const config = parseServerConfig(smile);
    expect(config.kycProvider).toBe("smileid");
    expect(config.smileId).toMatchObject({
      partnerId: "2290",
      environment: "sandbox",
      callbackUrl: "https://feenicks1.example/api/webhooks/smile-id",
      privacyPolicyUrl: "https://feenicks1.example/legal/privacy",
    });
    expect(config.problems).toEqual([]);
  });

  it("falls back to staff review when anything is missing or unsafe, without printing the key", () => {
    for (const broken of [
      { ...smile, SMILE_ID_API_KEY: "" },
      { ...smile, SMILE_ID_PARTNER_ID: "0123" },
      { ...smile, NEXT_PUBLIC_SITE_URL: "http://localhost:3000" },
      { ...smile, SMILE_ID_ENV: "live" },
    ]) {
      const config = parseServerConfig(broken);
      expect(config.kycProvider).toBe("manual");
      expect(config.smileId).toBeNull();
      expect(config.problems.length).toBeGreaterThan(0);
      expect(config.problems.join(" ")).not.toContain("k".repeat(40));
    }
  });

  it("refuses the sandbox in production", () => {
    const config = parseServerConfig({ ...smile, APP_ENV: "production" });
    expect(config.smileId).toBeNull();
    expect(config.problems).toContain("Production must use SMILE_ID_ENV=production.");
  });
});
