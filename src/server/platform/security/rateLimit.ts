import "server-only";

import { supabaseAsServer } from "@/server/db/supabaseClients";
import type { RateLimitRule } from "@/server/platform/http/secureRoute";
import { COMMON_MESSAGES, ExpectedProblem, HTTP_STATUS } from "@/server/platform/http/apiAnswer";

/**
 * Rate limits: "at most N tries in this many seconds", counted in Postgres.
 *
 * In simple words: every try (a log-in, a code, a PIN) adds 1 to a counter in
 * the database. When the counter reaches the limit, more tries are refused
 * until the time window is over. This makes guessing a PIN or password useless.
 *
 * The counting itself happens in the database function `rate_limit_hit`
 * (supabase/migrations/20261223000001_foundations.sql), in one step, so two
 * tries arriving at the same moment can't both slip through.
 *
 * Kept in a Supabase table for now (decision 6 in docs/4-decisions.md):
 * simple, and nothing extra to run. If it gets busy, this one file can switch
 * to a faster store such as Redis; nothing else changes.
 *
 * Fail closed: if the counter can't be reached, the try is refused (OWASP A10).
 */
export async function takeRateLimitToken(key: string, rule: RateLimitRule): Promise<boolean> {
  const supabase = supabaseAsServer();
  if (!supabase) throw new ExpectedProblem(HTTP_STATUS.serviceUnavailable, COMMON_MESSAGES.notAvailable);

  const { data, error } = await supabase.rpc("rate_limit_hit", {
    p_key: key,
    p_max: rule.max,
    p_window_seconds: rule.perSeconds,
  });
  if (error) throw new Error(`Rate limit check failed: ${error.message}`);
  return data === true;
}
