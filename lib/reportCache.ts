/**
 * Server-only cache of AI reports in Supabase, keyed by a SHA-256 of the
 * chat's normalized stats. Identical chats get the same report for $0.
 *
 * The `report_cache` table is locked down (RLS, no policies, no grants);
 * the only way in is the `get_cached_report` / `put_cached_report` RPCs,
 * which only the service role may execute. Rows expire after 30 days
 * (filtered on read, purged daily by pg_cron).
 *
 * Every failure is soft: without SUPABASE_SERVICE_ROLE_KEY, or if Supabase is
 * down, analysis simply runs uncached.
 */

import { createHash } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { AIReport } from "./openaiAnalyzer";
import type { AIPayload } from "./sampler";

let client: SupabaseClient | null | undefined;

function getClient(): SupabaseClient | null {
  if (client !== undefined) return client;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  client =
    url && key
      ? createClient(url, key, {
          auth: { persistSession: false, autoRefreshToken: false },
        })
      : null;
  return client;
}

/** Deterministic hash of everything that shapes the report. */
export function reportHash(payload: AIPayload, version: string): string {
  // The digest holds every computed statistic (per-user, per-year, hours,
  // words…), so identical chats hash the same and different ones never do.
  const normalized = {
    v: version,
    category: payload.category,
    groupName: payload.groupName ?? null,
    participants: payload.participants,
    digest: payload.digest,
  };
  return createHash("sha256").update(JSON.stringify(normalized)).digest("hex");
}

export async function getCachedReport(hash: string): Promise<AIReport | null> {
  const db = getClient();
  if (!db) return null;
  try {
    const { data, error } = await db.rpc("get_cached_report", { p_hash: hash });
    if (error) {
      console.error("[cache] read failed:", error.code ?? error.message);
      return null;
    }
    return (data as AIReport | null) ?? null;
  } catch {
    return null;
  }
}

export async function putCachedReport(
  hash: string,
  report: AIReport,
  model: string,
): Promise<void> {
  const db = getClient();
  if (!db) return;
  try {
    const { error } = await db.rpc("put_cached_report", {
      p_hash: hash,
      p_report: report,
      p_model: model,
    });
    if (error)
      console.error("[cache] write failed:", error.code ?? error.message);
  } catch {
    // Cache is best-effort.
  }
}
