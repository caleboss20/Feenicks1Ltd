/**
 * Privacy check without Docker: `npm run check:rls`
 *
 * In simple words: makes two throwaway test users, Kofi and Ama, on the
 * online Supabase project, logs in as each through the PUBLIC key (exactly
 * as a hacked phone could), and tries to read or change things it must not.
 * Every try must be refused. The two users are deleted at the end, whatever
 * happens.
 *
 * It is the same promise as supabase/tests/identity_rls.test.sql (which needs
 * Docker), checked from the outside instead.
 *
 * Needs, in .env.local (read by Node itself through --env-file; this script
 * never prints them): NEXT_PUBLIC_SUPABASE_URL,
 * NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY and SUPABASE_SECRET_KEY (only to make
 * and delete the two test users).
 *
 * Exit code 0 = every check passed; 1 = something was allowed that shouldn't be.
 */

import { randomBytes } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const secretKey = process.env.SUPABASE_SECRET_KEY;
if (!url || !publishableKey || !secretKey) {
  console.error("check:rls needs NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY and SUPABASE_SECRET_KEY in .env.local.");
  process.exit(1);
}

const noSession = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
const admin = createClient(url, secretKey, noSession);
const results = [];

/** Records one check: `passed` must be true for the database to be safe. */
function check(name, passed, detail = "") {
  results.push({ name, passed });
  console.log(`${passed ? "PASS" : "FAIL"}  ${name}${passed || !detail ? "" : `  (${detail})`}`);
}

/** A refused request: an error, or (for reads) no rows at all. */
const refused = ({ error, data }) => Boolean(error) || (Array.isArray(data) && data.length === 0);

async function makeTestUser(label) {
  const email = `rls-check-${label}-${randomBytes(6).toString("hex")}@feenicks1.test`;
  const password = randomBytes(24).toString("base64url");
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (error) throw new Error(`Could not make the ${label} test user: ${error.message}`);
  const client = createClient(url, publishableKey, noSession);
  const signIn = await client.auth.signInWithPassword({ email, password });
  if (signIn.error) throw new Error(`Could not log in as ${label}: ${signIn.error.message}`);
  return { id: data.user.id, client };
}

const made = [];
try {
  const kofi = await makeTestUser("kofi");
  made.push(kofi.id);
  const ama = await makeTestUser("ama");
  made.push(ama.id);
  const db = kofi.client;

  const own = await db.from("profiles").select("user_id, account_step");
  check("Kofi sees exactly one profile, his own", !own.error && own.data?.length === 1 && own.data[0].user_id === kofi.id);
  check("a new account starts at verify-email", own.data?.[0]?.account_step === "verify-email");

  check("Kofi can't read Ama's profile", refused(await db.from("profiles").select("*").eq("user_id", ama.id)));
  check("Kofi can't read Ama's security settings", refused(await db.from("security_settings").select("user_id").eq("user_id", ama.id)));
  check("Kofi can read his own non-secret security columns", !(await db.from("security_settings").select("pin_verified_at, two_factor_method")).error);
  check("Kofi can't read any PIN hash, not even his own", Boolean((await db.from("security_settings").select("pin_hash")).error));
  check("Kofi can't read the Forgot-PIN pass or device reset time",
    Boolean((await db.from("security_settings").select("pin_reset_token_hash, trusted_devices_reset_at")).error));

  const stepChange = await db.from("profiles").update({ account_step: "complete" }).eq("user_id", kofi.id).select();
  check("Kofi can't move his own step forward", refused(stepChange));
  const triesChange = await db.from("security_settings").update({ pin_failed_attempts: 0 }).eq("user_id", kofi.id).select();
  check("Kofi can't reset his own PIN tries", refused(triesChange));

  check("Kofi can't call the step function", Boolean((await db.rpc("advance_account_step", { p_user_id: kofi.id, p_to: "complete" })).error));
  check("Kofi can't call the wrong-PIN function (so he can't lock Ama out)",
    Boolean((await db.rpc("record_wrong_pin", { p_user_id: ama.id, p_max_attempts: 5 })).error));
  check("Kofi can't call the rate-limit function", Boolean((await db.rpc("rate_limit_hit", { p_key: "x", p_max: 1, p_window_seconds: 60 })).error));

  check("Kofi can't read the audit log", refused(await db.from("audit_log").select("id").limit(1)));
  check("Kofi can't write to the audit log",
    Boolean((await db.from("audit_log").insert({ action: "fake.line", actor_type: "user", actor_id: kofi.id })).error));
  check("Kofi can't read the rate-limit counters", refused(await db.from("rate_limit_counters").select("key").limit(1)));

  const anonymous = createClient(url, publishableKey, noSession);
  check("a logged-out visitor can't read profiles", refused(await anonymous.from("profiles").select("user_id").limit(1)));
} catch (error) {
  check("the check itself ran", false, error instanceof Error ? error.message : String(error));
} finally {
  // Up to 3 tries each: a dropped connection must not leave a test user behind.
  for (const id of made) {
    let lastError = null;
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const { error } = await admin.auth.admin.deleteUser(id);
        // "not found" means an earlier try already worked and only its answer was lost.
        lastError = error && error.status !== 404 ? error : null;
      } catch (error) {
        lastError = error;
      }
      if (!lastError) break;
      await new Promise((resolve) => setTimeout(resolve, 1000 * attempt));
    }
    if (lastError) console.error(`Could not delete test user ${id}: ${lastError.message}. Delete it in the dashboard.`);
  }
}

const failed = results.filter((result) => !result.passed).length;
console.log(failed === 0 ? `\nAll ${results.length} privacy checks passed.` : `\n${failed} of ${results.length} checks FAILED.`);
process.exit(failed === 0 ? 0 : 1);
