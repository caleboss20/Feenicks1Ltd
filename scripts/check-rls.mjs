/**
 * Privacy check without Docker: `npm run check:rls`
 *
 * In simple words: makes two throwaway test users, Kofi and Ama, on the
 * online Supabase project, logs in as each through the PUBLIC key (exactly
 * as a hacked phone could), and tries to read or change things it must not.
 * Every try must be refused. The two users (and the KYC rows and test photo
 * made for them) are deleted at the end, whatever happens.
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

  // ── KYC (migration 4). Rows are made with the secret key, as our server would. ──
  const randomPhone = () => `2${String(randomBytes(4).readUInt32BE() % 100000000).padStart(8, "0")}`;
  const details = (id) => ({
    user_id: id, full_name: "Test Person", date_of_birth: "1990-01-01", gender: "female",
    phone: randomPhone(), digital_address: "GA-123-4567", details_saved_at: new Date().toISOString(),
  });
  for (const id of [kofi.id, ama.id]) {
    const { error } = await admin.from("customer_details").insert(details(id));
    if (error) throw new Error(`Could not prepare customer details: ${error.message}`);
  }
  const { data: amaCheck, error: checkError } = await admin
    .from("kyc_submissions").insert({ user_id: ama.id, nationality: "GH", document_type: "ghana-card" }).select("id").single();
  if (checkError) throw new Error(`Could not prepare an ID check: ${checkError.message}`);
  const { error: riskError } = await admin
    .from("risk_profiles").insert({ user_id: ama.id, segment: "investor", answers: {}, score: 10, level: "conservative" });
  if (riskError) throw new Error(`Could not prepare a risk profile: ${riskError.message}`);
  const amaPhotoPath = `${ama.id}/${amaCheck.id}/id-front.jpg`;
  const { error: uploadError } = await admin.storage.from("kyc-documents")
    .upload(amaPhotoPath, new Uint8Array([0xff, 0xd8, 0xff, 0xe0]), { contentType: "image/jpeg" });
  if (uploadError) throw new Error(`Could not prepare a test photo: ${uploadError.message}`);

  const ownDetails = await db.from("customer_details").select("user_id, full_name");
  check("Kofi reads exactly one customer-details row, his own",
    !ownDetails.error && ownDetails.data?.length === 1 && ownDetails.data[0].user_id === kofi.id);
  check("Kofi can't read Ama's name, phone or address", refused(await db.from("customer_details").select("*").eq("user_id", ama.id)));
  check("Kofi can read where his own ID checks stand", !(await db.from("kyc_submissions").select("id, status, rejection_reason")).error);
  check("Kofi can't read Ama's ID check", refused(await db.from("kyc_submissions").select("id").eq("user_id", ama.id)));
  check("Kofi can't read photo paths, the reviewer or the staff note",
    Boolean((await db.from("kyc_submissions").select("selfie_path, id_front_path, reviewed_by, review_note")).error));
  check("Kofi can't read Ama's risk profile", refused(await db.from("risk_profiles").select("id").eq("user_id", ama.id)));
  check("Kofi can't change his own phone number directly",
    refused(await db.from("customer_details").update({ phone: randomPhone() }).eq("user_id", kofi.id).select()));
  check("Kofi can't approve his own ID check by writing it",
    Boolean((await db.from("kyc_submissions").insert({ user_id: kofi.id, nationality: "GH", document_type: "passport", status: "approved" })).error));
  check("Kofi can't add a risk profile directly",
    Boolean((await db.from("risk_profiles").insert({ user_id: kofi.id, segment: "investor", answers: {}, score: 18, level: "aggressive" })).error));
  check("Kofi can't see who is on staff", refused(await db.from("staff_roles").select("user_id").limit(1)));
  check("Kofi can't call the review function",
    Boolean((await db.rpc("review_kyc_submission", { p_submission_id: amaCheck.id, p_reviewer: kofi.id, p_decision: "approved", p_note: null, p_reason: null })).error));
  check("Kofi can't list Ama's ID photos", refused(await db.storage.from("kyc-documents").list(ama.id)));
  check("Kofi can't download Ama's ID photo", Boolean((await db.storage.from("kyc-documents").download(amaPhotoPath)).error));
  check("Kofi can't upload into the ID photo storage",
    Boolean((await db.storage.from("kyc-documents").upload(`${kofi.id}/fake.jpg`, new Uint8Array([0xff, 0xd8, 0xff]), { contentType: "image/jpeg" })).error));
  check("Kofi can't make a public link to Ama's ID photo",
    Boolean((await db.storage.from("kyc-documents").createSignedUrl(amaPhotoPath, 60)).error));
  // Migration 6 (Smile ID): the provider's verdict, the camera session and its messages are server-only.
  check("Kofi can't read the Smile ID verdict or camera session of his own check",
    Boolean((await db.from("kyc_submissions").select("provider_status, provider_session_hash, provider_result")).error));
  check("Kofi can't read Smile ID's messages", refused(await db.from("webhook_events").select("id").limit(1)));
  check("Kofi can't write a fake Smile ID message",
    Boolean((await db.from("webhook_events").insert({ provider: "smileid", event_key: "fake", payload: {} })).error));

  // Staff accounts (migration 8): a customer can't make themselves staff or fake a staff session.
  check("Kofi can't make himself a staff account",
    Boolean((await db.rpc("make_staff_account", { p_user_id: kofi.id })).error));
  check("Kofi can't change his account kind",
    (await db.from("profiles").update({ account_kind: "staff" }).eq("user_id", kofi.id).select("user_id")).data?.length !== 1);
  check("Kofi can't give himself a staff role",
    Boolean((await db.from("staff_roles").insert({ user_id: kofi.id, role: "kyc_reviewer" })).error));
  check("Kofi can't read or start a staff session",
    refused(await db.from("staff_activity").select("user_id").limit(1)) &&
      Boolean((await db.rpc("start_staff_activity", { p_user_id: kofi.id })).error) &&
      Boolean((await db.rpc("touch_staff_activity", { p_user_id: kofi.id, p_idle_seconds: 900 })).error));
  check("even our server can't give a staff role to a customer account",
    Boolean((await admin.from("staff_roles").insert({ user_id: kofi.id, role: "kyc_reviewer" })).error));
  check("Kofi is still a customer after all that",
    (await admin.from("profiles").select("account_kind").eq("user_id", kofi.id).single()).data?.account_kind === "customer");

  const anonymous = createClient(url, publishableKey, noSession);
  check("a logged-out visitor can't read profiles", refused(await anonymous.from("profiles").select("user_id").limit(1)));
  check("a logged-out visitor can't read customer details", refused(await anonymous.from("customer_details").select("user_id").limit(1)));
  check("a logged-out visitor can't read Smile ID's messages", refused(await anonymous.from("webhook_events").select("id").limit(1)));
} catch (error) {
  check("the check itself ran", false, error instanceof Error ? error.message : String(error));
} finally {
  // KYC rows block deleting a user (records must be kept), so the test's own rows go first.
  for (const id of made) {
    const { data: files } = await admin.storage.from("kyc-documents").list(id);
    for (const folder of files ?? []) {
      const { data: inner } = await admin.storage.from("kyc-documents").list(`${id}/${folder.name}`);
      const paths = (inner ?? []).map((file) => `${id}/${folder.name}/${file.name}`);
      if (paths.length) await admin.storage.from("kyc-documents").remove(paths);
    }
    await admin.from("kyc_submissions").delete().eq("user_id", id);
    await admin.from("risk_profiles").delete().eq("user_id", id);
    await admin.from("customer_details").delete().eq("user_id", id);
  }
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
