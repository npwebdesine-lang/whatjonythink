/**
 * Keeps the latest analysis in sessionStorage — it never leaves the browser
 * tab and disappears when the tab is closed.
 */

import type { RelationshipCategory } from "./categories";
import type { AIReport } from "./openaiAnalyzer";
import type { ChatStats } from "./whatsappParser";

export interface AnalysisResult {
  category: RelationshipCategory;
  /** The name the user typed for the chat, if any. */
  groupName?: string;
  stats: ChatStats;
  report: AIReport | null;
  error?: string;
}

const KEY = "wjt:result";
const REVEALED_KEY = "wjt:revealed";

export function saveResult(result: AnalysisResult): boolean {
  try {
    sessionStorage.removeItem(REVEALED_KEY);
    sessionStorage.setItem(KEY, JSON.stringify(result));
    return true;
  } catch {
    return false;
  }
}

/** Which sealed cards / sections the user already opened (survives refresh). */
export function readRevealed(): Set<string> {
  try {
    const raw = sessionStorage.getItem(REVEALED_KEY);
    return new Set(raw ? (JSON.parse(raw) as string[]) : []);
  } catch {
    return new Set();
  }
}

export function saveRevealed(ids: Set<string>) {
  try {
    sessionStorage.setItem(REVEALED_KEY, JSON.stringify([...ids]));
  } catch {
    // Not critical — cards just start sealed again.
  }
}

export function clearResult() {
  try {
    sessionStorage.removeItem(REVEALED_KEY);
    sessionStorage.removeItem(KEY);
  } catch {
    // Storage unavailable — nothing to clear.
  }
}

/** True for a report in the current (essay) shape. */
function isEssayReport(report: unknown): report is AIReport {
  const r = report as Partial<AIReport> | null;
  return (
    !!r &&
    typeof r.headline === "string" &&
    Array.isArray(r.intro) &&
    Array.isArray(r.chapters)
  );
}

/** A tab opened before the essay format still has the old report shape. */
function upgrade(result: AnalysisResult): AnalysisResult {
  if (!result.report || isEssayReport(result.report)) return result;
  return {
    ...result,
    report: null,
    error: "הדוח נשמר בגרסה קודמת של האתר.",
  };
}

// useSyncExternalStore needs a stable snapshot, so cache the parsed value.
let cachedRaw: string | null = null;
let cachedValue: AnalysisResult | null = null;

export function readResult(): AnalysisResult | null {
  let raw: string | null = null;
  try {
    raw = sessionStorage.getItem(KEY);
  } catch {
    return null;
  }
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    try {
      cachedValue = raw ? upgrade(JSON.parse(raw) as AnalysisResult) : null;
    } catch {
      cachedValue = null;
    }
  }
  return cachedValue;
}

export function subscribeResult(onChange: () => void) {
  window.addEventListener("storage", onChange);
  return () => window.removeEventListener("storage", onChange);
}
