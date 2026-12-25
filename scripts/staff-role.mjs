/**
 * Give or take away a staff role: `npm run staff:role -- <grant|revoke|list> [email] [role]`
 *
 *   npm run staff:role -- grant  person@company.com kyc_reviewer
 *   npm run staff:role -- revoke person@company.com kyc_reviewer
 *   npm run staff:role -- list
 *
 * In simple words: staff roles live in the staff_roles table, which no app
 * user can read or change. Until the staff console exists (build step 7),
 * an admin gives roles with this script. Every grant and removal is written
 * in the permanent audit log ("ops.staff-role-granted" / "-revoked").
 *
 * Because this changes who can see customers' IDs on the live project, run it
 * only with the founder's yes (docs/4-decisions.md, decision 18).
 *
 * Needs, in .env.local (read by Node itself through --env-file; this script
 * never prints them): NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY.
 *
 * The person must already have an account (they sign up in the app), and
 * staff must turn on two-step: the staff pages and API refuse them until then.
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
    details: { role: roleName, via: "scripts/staff-role.mjs" },
  });
  if (error) throw new Error(`Audit log write failed: ${error.message}`);
}

if (command === "list") {
  const { data, error } = await admin.from("staff_roles").select("user_id, role, granted_at").order("granted_at");
  if (error) throw new Error(error.message);
  if (!data.length) console.log("No staff roles yet.");
  for (const row of data) {
    const { data: found } = await admin.auth.admin.getUserById(row.user_id);
    const user = found?.user;
    console.log(`${row.role.padEnd(16)} ${user?.email ?? row.user_id}  two-step: ${user && hasTwoStep(user) ? "on" : "OFF"}`);
  }
} else if ((command === "grant" || command === "revoke") && email && ROLES.includes(role)) {
  const user = await findUser(email);
  if (!user) {
    console.error("No account with that email. The person signs up in the app first.");
    process.exit(1);
  }
  if (command === "grant") {
    const { error } = await admin.from("staff_roles").upsert({ user_id: user.id, role }, { onConflict: "user_id,role", ignoreDuplicates: true });
    if (error) throw new Error(`Could not give the role: ${error.message}`);
    await audit("ops.staff-role-granted", user, role);
    console.log(`Gave ${role}.${hasTwoStep(user) ? "" : " Two-step is OFF: staff pages stay closed until it is turned on."}`);
  } else {
    const { error } = await admin.from("staff_roles").delete().eq("user_id", user.id).eq("role", role);
    if (error) throw new Error(`Could not remove the role: ${error.message}`);
    await audit("ops.staff-role-revoked", user, role);
    console.log(`Removed ${role}.`);
  }
} else {
  console.error(`Use: npm run staff:role -- <grant|revoke> <email> <${ROLES.join("|")}>, or: npm run staff:role -- list`);
  process.exit(1);
}
