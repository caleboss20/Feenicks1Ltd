/**
 * Staff accounts and roles: `npm run staff:role -- <command> ...`
 *
 *   npm run staff:role -- make-staff     person@company.com   (a new, unused account becomes staff)
 *   npm run staff:role -- grant          person@company.com kyc_reviewer
 *   npm run staff:role -- revoke         person@company.com kyc_reviewer
 *   npm run staff:role -- reset-two-step person@company.com   (lost phone: they set it up again at next log-in)
 *   npm run staff:role -- list
 *
 * Full guide: docs/7-setup-and-checks.md, section 7.6b.
 *
 * In simple words: staff roles live in the staff_roles table, which no app
 * user can read or change. Until the staff console exists (build step 7),
 * an admin gives roles with this script. Every grant and removal is written
 * in the permanent audit log ("ops.staff-role-granted" / "-revoked").
 *
 * Because this changes who can see customers' IDs on the live project, run it
 * only with the backend developer's yes (docs/4-decisions.md, decision 18).
 *
 * Needs, in .env.local (read by Node itself through --env-file; this script
 * never prints them): NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY.
 *
 * The person's account is created in the Supabase dashboard (Authentication →
 * Users → Add user, "Auto Confirm User" ticked), then made staff here. Only
 * staff accounts can hold roles (the database refuses otherwise, migration 8).
 * They log in at /ops/login and set up their authenticator the first time.
 */

import { createClient } from "@supabase/supabase-js";

const ROLES = ["support", "kyc_reviewer", "finance_maker", "finance_checker", "admin"];
const [command, email, role] = process.argv.slice(2);

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const secretKey = process.env.SUPABASE_SECRET_KEY;
if (!url || !secretKey) {
  console.error("staff:role needs NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY in .env.local.");
  process.exit(1);
}
const admin = createClient(url, secretKey, { auth: { persistSession: false, autoRefreshToken: false } });

/** Finds an account by email (case ignored), page by page. */
async function findUser(address) {
  const wanted = address.trim().toLowerCase();
  for (let page = 1; page <= 100; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw new Error(`Could not list accounts: ${error.message}`);
    const found = data.users.find((user) => (user.email ?? "").toLowerCase() === wanted);
    if (found) return found;
    if (data.users.length < 200) return null;
  }
  return null;
}

/** True if this account has a verified two-step method (staff need one). */
function hasTwoStep(user) {
  return (user.factors ?? []).some((factor) => factor.status === "verified");
}

async function audit(action, user, roleName) {
  const { error } = await admin.from("audit_log").insert({
    action,
    actor_type: "system",
    actor_id: null,
    target_type: "user",
    target_id: user.id,
    details: { ...(roleName ? { role: roleName } : {}), via: "scripts/staff-role.mjs" },
  });
  if (error) throw new Error(`Audit log write failed: ${error.message}`);
}

if (command === "list") {
  const { data: staff, error } = await admin.from("profiles").select("user_id").eq("account_kind", "staff");
  if (error) throw new Error(error.message);
  if (!staff.length) console.log("No staff accounts yet.");
  for (const { user_id: id } of staff) {
    const { data: found } = await admin.auth.admin.getUserById(id);
    const user = found?.user;
    const { data: roles } = await admin.from("staff_roles").select("role").eq("user_id", id);
    const names = (roles ?? []).map((row) => row.role).join(", ") || "no roles";
    console.log(`${user?.email ?? id}  roles: ${names}  two-step: ${user && hasTwoStep(user) ? "on" : "not set up"}`);
  }
} else if (command === "make-staff" && email) {
  const user = await findUser(email);
  if (!user) {
    console.error("No account with that email. Create it first in the Supabase dashboard (Authentication → Users → Add user).");
    process.exit(1);
  }
  const { data, error } = await admin.rpc("make_staff_account", { p_user_id: user.id });
  if (error) throw new Error(`Could not make the staff account: ${error.message}`);
  if (data === "used-as-customer") {
    console.error("Refused: this account has been used as a customer. Staff need their own, new account.");
    process.exit(1);
  }
  if (data === "made-staff") await audit("ops.staff-account-made", user, null);
  console.log(data === "made-staff" ? "This account is now a staff account." : "Already a staff account.");
} else if (command === "reset-two-step" && email) {
  const user = await findUser(email);
  if (!user) {
    console.error("No account with that email.");
    process.exit(1);
  }
  const { data: kind } = await admin.from("profiles").select("account_kind").eq("user_id", user.id).single();
  if (kind?.account_kind !== "staff") {
    console.error("Refused: only for staff accounts (customers reset two-step in the app).");
    process.exit(1);
  }
  for (const factor of user.factors ?? []) {
    const { error } = await admin.auth.admin.mfa.deleteFactor({ id: factor.id, userId: user.id });
    if (error) throw new Error(`Could not remove the authenticator: ${error.message}`);
  }
  // Their current staff session ends: staff routes refuse until they log in again.
  const ended = await admin.rpc("end_staff_activity", { p_user_id: user.id });
  if (ended.error) throw new Error(`Could not end their staff session: ${ended.error.message}`);
  await audit("ops.staff-two-step-reset", user, null);
  console.log("Authenticator removed. They set up a new one at their next log-in at /ops/login.");
} else if ((command === "grant" || command === "revoke") && email && ROLES.includes(role)) {
  const user = await findUser(email);
  if (!user) {
    console.error("No account with that email. The person signs up in the app first.");
    process.exit(1);
  }
  if (command === "grant") {
    const { error } = await admin.from("staff_roles").upsert({ user_id: user.id, role }, { onConflict: "user_id,role", ignoreDuplicates: true });
    if (error?.message.includes("only for staff accounts")) {
      console.error("Refused: not a staff account. Run make-staff first (new, unused accounts only).");
      process.exit(1);
    }
    if (error) throw new Error(`Could not give the role: ${error.message}`);
    await audit("ops.staff-role-granted", user, role);
    console.log(`Gave ${role}.${hasTwoStep(user) ? "" : " They set up their authenticator at their first log-in at /ops/login."}`);
  } else {
    const { error } = await admin.from("staff_roles").delete().eq("user_id", user.id).eq("role", role);
    if (error) throw new Error(`Could not remove the role: ${error.message}`);
    await audit("ops.staff-role-revoked", user, role);
    console.log(`Removed ${role}.`);
  }
} else {
  console.error(
    `Use: npm run staff:role -- make-staff <email> | grant <email> <role> | revoke <email> <role> | reset-two-step <email> | list\nRoles: ${ROLES.join(", ")}`,
  );
  process.exit(1);
}
