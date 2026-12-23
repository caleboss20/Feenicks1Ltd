import "server-only";

import { supabaseAsServer } from "@/server/db/supabaseClients";

/**
 * The audit log: a permanent record of every security and money action.
 *
 * In simple words: like a CCTV camera for the system. Every time someone logs
 * in, changes their PIN, pays in or asks for a withdrawal, one line is
 * written: who, what, when, from where. The table can only be added to: the
 * database itself refuses to change or delete a line
 * (supabase/migrations/20261223000001_foundations.sql), so nobody, not even
 * staff, can quietly rewrite history (OWASP A09, A08).
 *
 * Details are cleaned before saving: anything that looks like a password,
 * PIN, code, token or key is replaced by "[removed]".
 */

export type AuditActor =
  | { type: "user"; id: string }
  | { type: "staff"; id: string }
  | { type: "system" };

export type AuditEntry = {
  /** What happened, as "area.action", e.g. "auth.log-in", "withdrawal.requested". */
  action: string;
  actor: AuditActor;
  /** What it happened to, e.g. { type: "withdrawal", id: "WD48291736" }. */
  target?: { type: string; id: string };
  /** The request's reference, so a log line and a support ticket can be matched. */
  requestId?: string;
  /** Extra facts worth keeping, e.g. { amountPesewas: 50000 }. Cleaned before saving. */
  details?: Record<string, unknown>;
};

/** Words that mark a secret. A key containing any of them is never stored. */
const SECRET_KEY_WORDS = ["password", "pin", "code", "token", "secret", "otp", "key", "cookie", "authorization"];
const REMOVED = "[removed]";
/** How deep nested details are cleaned; deeper levels are dropped. */
const MAX_DETAIL_DEPTH = 4;

/** Removes secrets from details, at every level. Exported for tests. */
export function removeSecrets(value: unknown, depth = 0): unknown {
  if (depth > MAX_DETAIL_DEPTH) return REMOVED;
  if (Array.isArray(value)) return value.map((item) => removeSecrets(item, depth + 1));
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, inner]) => [
        key,
        isSecretKey(key) ? REMOVED : removeSecrets(inner, depth + 1),
      ]),
    );
  }
  return value;
}

function isSecretKey(key: string): boolean {
  const lowered = key.toLowerCase();
  return SECRET_KEY_WORDS.some((word) => lowered.includes(word));
}

/**
 * Writes one audit line. If it can't be written, it throws: a money action
 * must not go ahead without its record (callers run both in one transaction
 * once the ledger exists, build step 4).
 */
export async function writeAudit(entry: AuditEntry): Promise<void> {
  const supabase = supabaseAsServer();
  if (!supabase) throw new Error("Audit log unavailable: Supabase is not configured.");

  const { error } = await supabase.from("audit_log").insert({
    action: entry.action,
    actor_type: entry.actor.type,
    actor_id: entry.actor.type === "system" ? null : entry.actor.id,
    target_type: entry.target?.type ?? null,
    target_id: entry.target?.id ?? null,
    request_id: entry.requestId ?? null,
    details: removeSecrets(entry.details ?? {}),
  });
  if (error) throw new Error(`Audit log write failed: ${error.message}`);
}
