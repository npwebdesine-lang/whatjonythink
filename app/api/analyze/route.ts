/**
 * POST /api/analyze
 *
 * Body: the AIPayload built in the browser's Web Worker (lib/sampler.ts)
 *   { category, groupName?, participants, digest, blocks }
 * sent as JSON, gzip-compressed when the browser supports CompressionStream
 * (header `x-payload-encoding: gzip`).
 *
 * The raw chat never reaches the server — even a 50 MB, 10-year export is
 * reduced on-device to a digest plus ~60K chars of redacted excerpts
 * (≤ ~150 KB JSON, ~40 KB gzipped), far below Vercel's 4.5 MB body limit.
 * The report is cached in Supabase by content hash, so re-analyzing the same
 * chat costs nothing.
 *
 * Response: { report, cached } or { error }.
 */

import { gunzipSync } from "node:zlib";
import {
  CATEGORY_LABELS,
  DEFAULT_MODEL,
  OpenAIAnalyzerError,
  PROMPT_VERSION,
  analyzeChatWithOpenAI,
} from "@/lib/openaiAnalyzer";
import { getCachedReport, putCachedReport, reportHash } from "@/lib/reportCache";
import {
  BLOCK_KINDS,
  MAX_BLOCKS,
  MAX_PARTICIPANTS,
  MAX_RANT_CHARS,
  MAX_TOTAL_LINES,
  type AIPayload,
  type SampleBlock,
} from "@/lib/sampler";

// gpt-4o writing a ~2,000-word Hebrew essay can take a few minutes.
export const maxDuration = 300;

/** Raw request body (compressed or not). */
const MAX_BODY_BYTES = 400 * 1024;
/** Decompressed JSON. */
const MAX_JSON_BYTES = 600 * 1024;
const MAX_GROUP_NAME = 100;
const MAX_NAME = 80;
const MAX_TITLE = 600;

class RequestError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

function json(body: unknown, status = 200) {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const isShortString = (v: unknown, max: number): v is string =>
  typeof v === "string" && v.length > 0 && v.length <= max;

function validatePayload(body: unknown): AIPayload {
  const bad = (what: string) => new RequestError(`בקשה לא תקינה (${what}).`, 400);
  if (!isObject(body)) throw bad("body");

  const { category, groupName, participants, digest, blocks } = body;

  if (typeof category !== "string" || !Object.hasOwn(CATEGORY_LABELS, category))
    throw bad("category");
  if (groupName !== undefined && typeof groupName !== "string") throw bad("groupName");

  if (
    !Array.isArray(participants) ||
    participants.length === 0 ||
    participants.length > MAX_PARTICIPANTS ||
    !participants.every((p) => isShortString(p, MAX_NAME))
  )
    throw bad("participants");

  if (
    !isObject(digest) ||
    !isObject(digest.summary) ||
    !isObject(digest.span) ||
    !Array.isArray(digest.users)
  )
    throw bad("digest");

  if (!Array.isArray(blocks) || blocks.length === 0 || blocks.length > MAX_BLOCKS)
    throw bad("blocks");
  let lines = 0;
  for (const block of blocks as SampleBlock[]) {
    if (
      !isObject(block) ||
      !(BLOCK_KINDS as readonly string[]).includes(block.kind) ||
      !isShortString(block.title, MAX_TITLE) ||
      !Array.isArray(block.lines)
    )
      throw bad("block");
    for (const line of block.lines) {
      if (
        !isObject(line) ||
        !isShortString(line.t, 20) ||
        !isShortString(line.author, MAX_NAME) ||
        typeof line.text !== "string" ||
        line.text.length > MAX_RANT_CHARS + 1
      )
        throw bad("line");
    }
    lines += block.lines.length;
  }
  if (lines === 0 || lines > MAX_TOTAL_LINES) throw bad("lines");

  return {
    category: category as AIPayload["category"],
    groupName:
      typeof groupName === "string" && groupName.trim()
        ? groupName.trim().slice(0, MAX_GROUP_NAME)
        : undefined,
    participants: participants as string[],
    digest: digest as AIPayload["digest"],
    blocks: blocks as SampleBlock[],
  };
}

async function readBody(request: Request): Promise<unknown> {
  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (contentLength > MAX_BODY_BYTES) throw new RequestError("הבקשה גדולה מדי.", 413);

  const raw = Buffer.from(await request.arrayBuffer());
  if (raw.length > MAX_BODY_BYTES) throw new RequestError("הבקשה גדולה מדי.", 413);

  let text: string;
  if (request.headers.get("x-payload-encoding") === "gzip") {
    try {
      text = gunzipSync(raw, { maxOutputLength: MAX_JSON_BYTES }).toString("utf8");
    } catch {
      throw new RequestError("הבקשה גדולה מדי או פגומה.", 413);
    }
  } else {
    if (raw.length > MAX_JSON_BYTES) throw new RequestError("הבקשה גדולה מדי.", 413);
    text = raw.toString("utf8");
  }

  try {
    return JSON.parse(text);
  } catch {
    throw new RequestError("הבקשה חייבת להיות JSON.", 400);
  }
}

export async function POST(request: Request) {
  try {
    const payload = validatePayload(await readBody(request));

    const hash = reportHash(payload, `${PROMPT_VERSION}:${DEFAULT_MODEL}`);
    const cached = await getCachedReport(hash);
    if (cached) return json({ report: cached, cached: true });

    try {
      const report = await analyzeChatWithOpenAI({
        payload,
        signal: AbortSignal.any([request.signal, AbortSignal.timeout(285_000)]),
      });
      await putCachedReport(hash, report, DEFAULT_MODEL);
      return json({ report, cached: false });
    } catch (error) {
      const message =
        error instanceof OpenAIAnalyzerError ? error.message : "ניתוח ה-AI נכשל.";
      console.error("[analyze] AI step failed:", message.slice(0, 300));
      return json({ error: "ניתוח ה-AI נכשל. נסו שוב בעוד רגע." }, 502);
    }
  } catch (error) {
    if (error instanceof RequestError) {
      return json({ error: error.message }, error.status);
    }
    console.error(
      "[analyze] unexpected error:",
      error instanceof Error ? error.name : "unknown",
    );
    return json({ error: "שגיאה לא צפויה בעיבוד הבקשה." }, 500);
  }
}
