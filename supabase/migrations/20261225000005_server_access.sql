-- =============================================================================
-- Migration 5: what our server's key may do on each table
--
-- In simple words: this Supabase project does not give its secret ("service
-- role") key any rights on new tables by itself. Migrations 1 to 4 only gave
-- rights to the database functions, so our server could call those but not
-- read or write the tables directly. Real mode would have failed on saving a
-- PIN, writing the audit log and all of KYC. Found by the privacy check on
-- 25 Dec 2026, before any real customer.
--
-- Least privilege: each table gets exactly what the server code does on it,
-- nothing more. No table gets "all". Keep this list in step with the code:
-- a new table in a migration gets its own grant line for the server.
-- =============================================================================

-- identity: reads the step and saves the referral code; steps move only
-- through advance_account_step().
grant select on public.profiles to service_role;
grant update (referred_by_code) on public.profiles to service_role;

-- identity: PIN hash, tries, lock, last PIN time, two-step method,
-- remembered-devices reset and the Forgot-PIN pass.
grant select, update on public.security_settings to service_role;

-- audit log: add lines only. Reading comes with the staff console; changing
-- or deleting is refused by its trigger anyway.
grant insert on public.audit_log to service_role;

-- rate_limit_counters: nothing. Only rate_limit_hit() and rate_limit_clean_up()
-- touch it, and they carry their own rights.

-- KYC (migration 4). Delete is for the privacy check's own test rows and, later,
-- removing records once the legal keeping period is over.
grant select, insert, update, delete on public.customer_details to service_role;
grant select, insert, update, delete on public.kyc_submissions to service_role;
-- Never updated (its trigger refuses), so no update right.
grant select, insert, delete on public.risk_profiles to service_role;
-- Read to check a staff member's roles. Roles are added by an admin in SQL until
-- the staff console exists (build step 7).
grant select on public.staff_roles to service_role;
