/**
 * Streaming WhatsApp chat export parser + local statistics (no AI).
 *
 * Built for 10-year group chats (500,000+ messages, 50 MB): lines are pushed
 * in one at a time and messages flow straight into bounded accumulators —
 * nothing ever holds the whole chat or an array of every message.
 *
 *   MessageParser    line → ChatMessage (multi-line, system notices, media)
 *   StatsAccumulator ChatMessage → ChatStats + ChatInsights, O(1)-ish memory
 *
 * Supports Android and iOS exports in Hebrew and English, e.g.:
 *   31/10/2026, 14:05 - Dana: היי
 *   31.10.2026, 14:05 - Dana: היי
 *   10/31/26, 2:05 PM - Dana: hi
 *   [31.10.2026, 14:05:23] Dana: היי
 *   [10/31/26, 2:05:23 PM] Dana: hi
 *   [31/10/2026, 2:05:23 אחה״צ] Dana: היי
 *
 * Timestamps are kept as "wall-clock" milliseconds (the local time written in
 * the file, encoded with Date.UTC) so results never depend on the timezone of
 * the machine running the code. Use the UTC getters when reading them back.
 *
 * Pure TypeScript, no Node or DOM APIs — runs in a Web Worker, the main
 * thread or Node (tests).
 */

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type DateOrder = "DMY" | "MDY" | "YMD";

export interface ChatMessage {
  /** Wall-clock time encoded as UTC milliseconds. */
  timestamp: number;
  /** "YYYY-MM-DD" */
  dateKey: string;
  hour: number;
  author: string;
  content: string;
  isMedia: boolean;
  isDeleted: boolean;
}

export interface ParsedChat {
  messages: ChatMessage[];
  systemMessageCount: number;
  dateOrder: DateOrder;
}

export interface HeatmapDay {
  date: string;
  count: number;
  /** 0 = Sunday ... 6 = Saturday */
  weekday: number;
}

export interface YearHeatmap {
  year: number;
  total: number;
  /** Highest daily count in the year — handy for color scaling. */
  max: number;
  /** Every day of the year, in order (365/366 entries). */
  days: HeatmapDay[];
}

export interface UserStats {
  name: string;
  /** Text + media messages (deleted placeholders excluded). */
  messageCount: number;
  /** Share of all messages, 0–100 (one decimal). */
  percentage: number;
  wordCount: number;
  mediaCount: number;
  conversationsStarted: number;
  /** Share of all conversations this user opened, 0–100 (one decimal). */
  conversationsStartedPercentage: number;
  /** Minutes until this user replied to someone else (within the window). */
  avgResponseMinutes: number | null;
  medianResponseMinutes: number | null;
  responseSamples: number;
}

export interface CountEntry {
  value: string;
  count: number;
}

export type MomentKind = "burst" | "late_night";

/** A cluster of messages worth a closer look ("drama", 2 AM deep talks). */
export interface ChatMoment {
  kind: MomentKind;
  /** Wall-clock ms of the first / last message in the moment. */
  startTs: number;
  endTs: number;
  /** "YYYY-MM-DD" of the first message. */
  date: string;
  count: number;
  /** Ordered by how much each person wrote during the moment. */
  participants: string[];
  /** Busiest stretch, in messages per minute. */
  peakPerMinute: number;
}

export interface ChatStats {
  summary: {
    totalMessages: number;
    totalWords: number;
    mediaMessages: number;
    deletedMessages: number;
    systemMessages: number;
    participants: number;
    totalConversations: number;
    firstMessageAt: string | null;
    lastMessageAt: string | null;
    activeDays: number;
    dateOrder: DateOrder;
  };
  users: UserStats[];
  topOpener: { name: string; conversationsStarted: number } | null;
  heatmap: YearHeatmap[];
  peakDay: { date: string; count: number } | null;
  longestSilence: { days: number; from: string; to: string } | null;
  /** Longest run of consecutive days with at least one message. */
  streak?: { days: number; from: string; to: string } | null;
  /** Index = hour of day (0–23). */
  hourlyHistogram: number[];
  topWords: CountEntry[];
  topEmojis: CountEntry[];
  moments: ChatMoment[];
}

/** Behavioural details per person — feeds the AI digest, not the UI. */
export interface UserInsight {
  name: string;
  textMessages: number;
  avgMessageLength: number;
  longestMessageChars: number;
  nightOwlPct: number;
  laughPct: number;
  questionPct: number;
  emojisPerMessage: number;
  topEmojis: string[];
  /** Words this person uses far more than everyone else (TF-IDF). */
  catchphrases: string[];
  /** Messages per calendar year. */
  perYear: Record<string, number>;
}

export interface YearInsight {
  year: number;
  messages: number;
  activeDays: number;
  topUsers: Array<{ name: string; sharePct: number }>;
  topWords: string[];
  topEmojis: string[];
}

export interface ChatInsights {
  users: UserInsight[];
  years: YearInsight[];
}

export interface AnalyzeOptions {
  /** A gap longer than this starts a new conversation. Default: 360 (6h). */
  conversationGapMinutes?: number;
  topWordsLimit?: number;
  topEmojisLimit?: number;
  /** Force the date order instead of auto-detecting it. */
  dateOrder?: DateOrder;
}

/**
 * A silence longer than this starts a new conversation, and replies slower
 * than this don't count as "responses" (they're a new conversation instead).
 */
export const CONVERSATION_GAP_MIN = 360;

// ---------------------------------------------------------------------------
// Regexes & dictionaries
// ---------------------------------------------------------------------------

// Bidi / invisible marks WhatsApp sprinkles into exports (especially Hebrew):
// LRM, RLM, ALM, LRE..RLO, LRI..PDI, BOM.
const BIDI_MARKS = /[‎‏؜‪-‮⁦-⁩﻿]/g;
const LEADING_LRM = /^[‎‏]/;

const DATE_PART = String.raw`(\d{1,4})[./-](\d{1,2})[./-](\d{1,4})`;
const TIME_PART = String.raw`(\d{1,2})[:.](\d{2})(?:[:.](\d{2}))?`;

// [31/10/2026, 14:05:23] Name: text
const IOS_HEADER = new RegExp(
  String.raw`^\[${DATE_PART},?\s+${TIME_PART}\s*([^\]]*?)\]\s*(.*)$`,
);
// 31/10/2026, 14:05 - Name: text
const ANDROID_HEADER = new RegExp(
  String.raw`^${DATE_PART},?\s+${TIME_PART}\s*([^\-–]*?)\s*[-–]\s(.*)$`,
);
// Cheap pre-check so continuation lines skip the full header regexes.
const MAYBE_HEADER = /^[\s‎‏﻿]*\[?\d/;

const AUTHOR_SPLIT = /^([^:]{1,80}?):\s?([\s\S]*)$/;

const PM_TOKENS = /^(pm|p\.m\.|p|אחה["״']?צ|אחר הצהריים|בערב|בלילה)$/i;
const AM_TOKENS = /^(am|a\.m\.|a|לפנה["״']?צ|לפני הצהריים|בבוקר)$/i;

const MEDIA_PATTERNS = new RegExp(
  [
    String.raw`<media omitted>`,
    String.raw`<המדיה לא נכללה>`,
    String.raw`<מדיה הושמטה>`,
    String.raw`^<(attached|מצורף|מצורפת):\s*[^>]+>$`,
    String.raw`^(image|video|audio|sticker|gif|document|contact card|video note|voice message) omitted$`,
    String.raw`^(תמונה|סרטון|וידאו|שמע|הקלטה|מדבקה|gif|מסמך|כרטיס איש קשר|הודעה קולית|הודעת וידאו) (הושמט|הושמטה|הושמטו)$`,
    String.raw`\((file attached|קובץ מצורף)\)$`,
    String.raw`^null$`,
    String.raw`^(missed (voice|video|group voice|group video) call|שיחה קולית שלא נענתה|שיחת וידאו שלא נענתה|שיחה קבוצתית שלא נענתה)`,
    String.raw`^(location|מיקום):\s*https?:\/\/`,
    String.raw`^(live location shared|שיתוף מיקום בזמן אמת|מיקום בזמן אמת)`,
    String.raw`^(poll|סקר):\s`,
    String.raw`^(view once (photo|video|voice message)|תמונה לצפייה חד[- ]פעמית|סרטון לצפייה חד[- ]פעמית)`,
  ].join("|"),
  "i",
);

const DELETED_PATTERNS =
  /^(this message was deleted|you deleted this message|this message was deleted by admin.*|waiting for this message.*|הודעה זו נמחקה|ההודעה נמחקה|מחקת את ההודעה הזו|מחקת הודעה זו|ההודעה נמחקה על ידי מנהל.*|ממתין להודעה הזו.*|ממתין להודעה.*)\.?$/i;

const EDITED_MARKERS =
  /\s*<(this message was edited|ההודעה נערכה|הודעה זו נערכה|נערכה)>\s*/gi;

/**
 * Phrases that only appear in WhatsApp's own notices. Tested against the
 * "author" part (Android: `Dana changed the subject from "a: b"`) and against
 * LRM-prefixed content (iOS: `[..] Group: ‎Dana added Avi`).
 */
const SYSTEM_PHRASES =
  /(end-to-end encrypted|מוצפנות מקצה לקצה|created (the )?group|created this group|יצר(ה|\/ה)? את הקבוצה|יצרת את הקבוצה|יצר(ה|\/ה)? קבוצה|\badded\b|\bremoved\b|\bleft\b|\bjoined\b|הוסיף|הוסיפה|הוספת|הסיר|הסירה|הסרת|יצא|יצאה|יצאת|הצטרף|הצטרפה|הצטרפת|changed (the subject|this group's|the group|their phone number|to|the settings)|שינה|שינתה|שינית|security code|קוד האבטחה|now an admin|מנהל(ת)? הקבוצה|disappearing messages|הודעות זמניות|הודעות נעלמות|pinned a message|הצמיד|הצמידה|business account|חשבון עסקי|messages to this group|this group is|הקבוצה הזו|turned (on|off)|הפעיל|הפעילה|כיבה|כיבתה|deleted this group|reset this group|community|הקהילה)/i;

/** Only WhatsApp writes this, wherever it appears. */
const STRICT_SYSTEM =
  /^(messages and calls are end-to-end encrypted|ההודעות והשיחות מוצפנות מקצה לקצה|messages to this group are now secured|this message was deleted by admin)/i;

const URL_PATTERN = /(https?:\/\/|www\.)\S+/gi;
const MENTION_PATTERN = /@\S+/g;
const LAUGH_PATTERN = /(חח+|ההה+|lol|haha|😂|🤣)/i;

// Built at runtime so the ES2017 compile target doesn't reject \p{...}.
const WORD_PATTERN = new RegExp(
  String.raw`[\p{L}\p{N}][\p{L}\p{M}\p{N}'׳״"]*`,
  "gu",
);
const QUOTE_EDGES = /^['׳״"]+|['׳״"]+$/g;
const LAUGH_TOKEN = /^(ח{2,}|ה{3,}|(ha){2,}h?|(he){2,}|lo+l|x+d|lmao+)$/;

const STOP_WORDS = new Set(
  [
    // Hebrew — pronouns, prepositions, conjunctions
    "של", "את", "על", "עם", "אל", "זה", "זאת", "זו", "זהו", "אני", "אתה",
    "אתם", "אתן", "הוא", "היא", "הם", "הן", "אנחנו", "אנו", "לא", "כן", "גם",
    "אבל", "או", "אם", "כי", "מה", "מי", "איך", "למה", "כמה", "איפה", "מתי",
    "יש", "אין", "היה", "היתה", "הייתה", "היו", "יהיה", "תהיה", "להיות", "כל",
    "עוד", "רק", "כבר", "אז", "פה", "שם", "כאן", "ככה", "כמו", "אותו", "אותה",
    "אותי", "אותך", "אותם", "אותנו", "לי", "לך", "לו", "לה", "לנו", "לכם",
    "להם", "להן", "שלי", "שלך", "שלו", "שלה", "שלנו", "שלכם", "שלהם", "אצל",
    "בין", "אחרי", "לפני", "תוך", "עד", "מן", "בו", "בה", "בי", "בך", "בהם",
    "ממני", "ממך", "ממנו", "ממנה", "הזה", "הזאת", "הזו", "האלה", "אלה", "אלו",
    "שזה", "שאני", "שהוא", "שהיא", "שיש", "שאין", "מאוד", "ממש", "סתם", "פשוט",
    "בסדר", "אוקיי", "אוקי", "וזה", "ואני", "וגם", "אולי", "עכשיו", "בכלל",
    "דרך", "בגלל", "כדי", "יותר", "פחות", "הכל", "הכול", "הרבה", "משהו",
    "מישהו", "שלא", "כאילו", "ביי", "נו", "אה", "אהה", "וואו", "ואז", "איזה",
    "איזו", "אפילו", "עדיין", "שוב", "הנה", "בעצם", "יעני", "לכן", "אחד", "אחת",
    // Hebrew — chat filler
    "טוב", "יאללה", "סבבה", "רגע", "אחי", "אחותי", "וואלה", "ואלה", "בדיוק",
    "נכון", "באמת", "היי", "הי", "לגמרי", "ברור", "אוק", "אמממ", "אממ", "ממ",
    "וזהו", "יופי", "אהלן",
    // English
    "the", "a", "an", "and", "or", "but", "if", "of", "to", "in", "on", "at",
    "for", "with", "by", "from", "as", "is", "are", "was", "were", "be", "been",
    "am", "it", "its", "this", "that", "these", "those", "i", "you", "he",
    "she", "we", "they", "me", "him", "her", "us", "them", "my", "your", "his",
    "our", "their", "so", "not", "no", "yes", "do", "does", "did", "have",
    "has", "had", "will", "would", "can", "could", "just", "what", "when",
    "where", "who", "how", "why", "there", "here", "then", "than", "too",
    "very", "all", "any", "some", "about", "up", "out", "ok", "okay", "im",
    "i'm", "it's", "dont", "don't", "u", "ur", "lol", "yeah", "like", "get",
    "got", "gonna", "oh", "hey", "hi",
    // WhatsApp export artifacts
    "media", "omitted", "null", "deleted", "message", "edited", "attached",
    "המדיה", "נכללה", "הושמט", "הושמטה", "נערכה", "ההודעה",
  ].map((w) => w.toLowerCase()),
);

// Hebrew one-letter prefixes (ו, ה, ב, ל, כ, מ, ש) glue onto stop-words:
// "שאני", "וזה", "בכל". These short words produce false positives when
// "stripped" from real words (בעל→על, מבין→בין, השם→שם), so they're excluded.
const HEBREW_PREFIXES = new Set(["ו", "ה", "ב", "ל", "כ", "מ", "ש"]);
const NOT_PREFIXABLE = new Set([
  "על", "עם", "אל", "את", "בין", "שם", "מן", "עד", "דרך", "בו", "בה", "בי",
  "בך", "לי", "לך", "לו", "לה", "פה", "אחד", "אחת", "טוב", "רגע", "אחי",
  "ברור", "נכון",
]);

function isStopWord(word: string): boolean {
  if (STOP_WORDS.has(word) || LAUGH_TOKEN.test(word)) return true;
  for (let k = 1; k <= 2 && k < word.length - 1; k++) {
    if (!HEBREW_PREFIXES.has(word[k - 1])) break;
    const rest = word.slice(k);
    if (STOP_WORDS.has(rest) && !NOT_PREFIXABLE.has(rest)) return true;
  }
  return false;
}

/** Meaningful words of a message (lowercased, stop-words removed), plus the raw word count. */
export function extractWords(content: string): { words: string[]; total: number } {
  const text = content.replace(URL_PATTERN, " ").replace(MENTION_PATTERN, " ");
  const words: string[] = [];
  let total = 0;
  for (const token of text.match(WORD_PATTERN) ?? []) {
    const word = token.replace(QUOTE_EDGES, "").toLowerCase();
    if (!word) continue;
    total++;
    if (word.length < 2 || /^\d+$/.test(word) || isStopWord(word)) continue;
    words.push(word);
  }
  return { words, total };
}

export function isLaugh(content: string): boolean {
  return LAUGH_PATTERN.test(content);
}

// ---------------------------------------------------------------------------
// Emoji (grapheme clusters)
// ---------------------------------------------------------------------------

const EMOJI_HINT = new RegExp(
  String.raw`\p{Extended_Pictographic}|\p{Regional_Indicator}|⃣`,
  "u",
);
const EMOJI_GRAPHEME = new RegExp(
  String.raw`\p{Emoji_Presentation}|️|⃣|\p{Regional_Indicator}{2}|\p{Extended_Pictographic}‍|[\u{E0020}-\u{E007F}]`,
  "u",
);

let segmenter: Intl.Segmenter | null | undefined;

/**
 * Every emoji in the text as a full grapheme cluster, so skin tones, ZWJ
 * families, keycaps and flags stay whole (👨‍👩‍👧 is one emoji, not three).
 * Text-style symbols such as ©, ® and ™ are ignored.
 */
export function extractEmojis(text: string): string[] {
  if (!EMOJI_HINT.test(text)) return [];
  if (segmenter === undefined) {
    segmenter =
      typeof Intl !== "undefined" && "Segmenter" in Intl
        ? new Intl.Segmenter("he", { granularity: "grapheme" })
        : null;
  }
  const out: string[] = [];
  if (segmenter) {
    for (const { segment } of segmenter.segment(text)) {
      if (EMOJI_HINT.test(segment) && EMOJI_GRAPHEME.test(segment))
        out.push(segment);
    }
    return out;
  }
  // Fallback for very old engines: code-point level only.
  for (const ch of text) if (EMOJI_GRAPHEME.test(ch)) out.push(ch);
  return out;
}

// ---------------------------------------------------------------------------
// Line → message parsing (streaming)
// ---------------------------------------------------------------------------

interface RawHeader {
  a: number;
  b: number;
  c: number;
  aDigits: number;
  hour: number;
  minute: number;
  second: number;
  meridiem: string;
  rest: string;
}

function matchHeader(line: string): RawHeader | null {
  const m = IOS_HEADER.exec(line) ?? ANDROID_HEADER.exec(line);
  if (!m) return null;
  return {
    a: Number(m[1]),
    b: Number(m[2]),
    c: Number(m[3]),
    aDigits: m[1].length,
    hour: Number(m[4]),
    minute: Number(m[5]),
    second: m[6] ? Number(m[6]) : 0,
    meridiem: m[7].replace(/[\s  ]+/g, " ").trim(),
    rest: m[8],
  };
}

function toTimestamp(h: RawHeader, order: DateOrder): number | null {
  let year: number, month: number, day: number;
  if (order === "YMD") [year, month, day] = [h.a, h.b, h.c];
  else if (order === "MDY") [month, day, year] = [h.a, h.b, h.c];
  else [day, month, year] = [h.a, h.b, h.c];

  if (year < 100) year += 2000;
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;

  let hour = h.hour;
  if (h.meridiem) {
    const token = h.meridiem.toLowerCase();
    if (PM_TOKENS.test(token) && hour < 12) hour += 12;
    else if (AM_TOKENS.test(token) && hour === 12) hour = 0;
  }
  if (hour > 23 || h.minute > 59 || h.second > 59) return null;

  const ts = Date.UTC(year, month - 1, day, hour, h.minute, h.second);
  // Reject impossible dates such as 31/02.
  if (new Date(ts).getUTCDate() !== day) return null;
  return ts;
}

export function cleanAuthor(name: string): string {
  return name
    .replace(BIDI_MARKS, "")
    .replace(/[  ]/g, " ")
    .replace(/^~\s*/, "")
    .trim();
}

export function dateKeyOf(ts: number): string {
  return new Date(ts).toISOString().slice(0, 10);
}

function isoOf(ts: number): string {
  return new Date(ts).toISOString().slice(0, 19);
}

/** Split a header's "rest" into author + first content line, or flag it as a system notice. */
function splitAuthor(
  rawRest: string,
  rest: string,
): { author: string; content: string } | null {
  const split = AUTHOR_SPLIT.exec(rest);
  if (!split) return null; // Android notice without a colon.
  const author = cleanAuthor(split[1]);
  if (!author || SYSTEM_PHRASES.test(author)) return null;

  const content = split[2];
  if (STRICT_SYSTEM.test(content.trim())) return null;

  // iOS prefixes its own notices (and media placeholders) with an LRM.
  const rawSplit = AUTHOR_SPLIT.exec(rawRest);
  const rawContent = rawSplit ? rawSplit[2] : "";
  if (LEADING_LRM.test(rawContent)) {
    const text = content.trim();
    if (
      !MEDIA_PATTERNS.test(text) &&
      !DELETED_PATTERNS.test(text) &&
      SYSTEM_PHRASES.test(text)
    ) {
      return null;
    }
  }
  return { author, content };
}

/** Lines buffered while the date order (DMY vs MDY) is still ambiguous. */
const ORDER_DETECTION_LINES = 20_000;
/** A single "message" never grows beyond this (protects against junk files). */
const MAX_MESSAGE_CHARS = 20_000;

interface Pending {
  timestamp: number;
  author: string | null;
  parts: string[];
  chars: number;
}

/**
 * Turns export lines into messages, one line at a time. Messages are emitted
 * through the callback as soon as the next header (or `finish()`) closes them.
 *
 * The date order is detected from the first lines that prove it (a day > 12);
 * until then lines are buffered (at most ORDER_DETECTION_LINES).
 */
export class MessageParser {
  systemMessageCount = 0;
  messageCount = 0;
  lastTimestamp: number | null = null;

  private order: DateOrder | null;
  private buffer: string[] = [];
  private current: Pending | null = null;

  constructor(
    private readonly onMessage: (message: ChatMessage) => void,
    forcedOrder?: DateOrder,
  ) {
    this.order = forcedOrder ?? null;
  }

  get dateOrder(): DateOrder {
    return this.order ?? "DMY";
  }

  pushLine(rawLine: string) {
    if (this.order) {
      this.processLine(rawLine);
      return;
    }
    this.buffer.push(rawLine);
    if (MAYBE_HEADER.test(rawLine)) {
      const h = matchHeader(rawLine.replace(BIDI_MARKS, "").trimStart());
      if (h) {
        if (h.aDigits === 4) this.order = "YMD";
        else if (h.a > 12) this.order = "DMY";
        else if (h.b > 12) this.order = "MDY";
      }
    }
    if (this.order || this.buffer.length >= ORDER_DETECTION_LINES) {
      this.order ??= "DMY"; // Israeli / Hebrew default.
      const lines = this.buffer;
      this.buffer = [];
      for (const line of lines) this.processLine(line);
    }
  }

  finish() {
    if (!this.order) {
      this.order = "DMY";
      const lines = this.buffer;
      this.buffer = [];
      for (const line of lines) this.processLine(line);
    }
    this.flush();
  }

  private processLine(rawLine: string) {
    const order = this.order!;
    if (MAYBE_HEADER.test(rawLine)) {
      const line = rawLine.replace(BIDI_MARKS, "");
      const header = matchHeader(line.trimStart());
      const ts = header ? toTimestamp(header, order) : null;
      if (header && ts !== null) {
        this.flush();
        // Keep the un-stripped rest so we can see iOS's LRM system prefix.
        const rawHeader = matchHeader(
          rawLine.replace(/^[\s‎‏﻿]+/, ""),
        );
        const split = splitAuthor(rawHeader?.rest ?? "", header.rest);
        this.current = split
          ? {
              timestamp: ts,
              author: split.author,
              parts: [split.content],
              chars: split.content.length,
            }
          : { timestamp: ts, author: null, parts: [], chars: 0 };
        return;
      }
    }
    // Continuation of a multi-line message (blank lines included).
    const cur = this.current;
    if (cur && cur.author !== null && cur.chars < MAX_MESSAGE_CHARS) {
      const line = rawLine.replace(BIDI_MARKS, "");
      cur.parts.push(line);
      cur.chars += line.length + 1;
    }
  }

  private flush() {
    const cur = this.current;
    if (!cur) return;
    this.current = null;
    if (cur.author === null) {
      this.systemMessageCount++;
      return;
    }
    const content = cur.parts.join("\n").replace(EDITED_MARKERS, " ").trim();
    this.messageCount++;
    this.lastTimestamp = cur.timestamp;
    this.onMessage({
      timestamp: cur.timestamp,
      dateKey: dateKeyOf(cur.timestamp),
      hour: new Date(cur.timestamp).getUTCHours(),
      author: cur.author,
      content,
      isMedia: MEDIA_PATTERNS.test(content),
      isDeleted: DELETED_PATTERNS.test(content),
    });
  }
}

/**
 * Split a raw export into lines. Handles \n, \r\n and lone \r, including a
 * \r\n pair split across two chunks.
 */
export class LineSplitter {
  private rest = "";

  constructor(private readonly onLine: (line: string) => void) {}

  push(chunk: string) {
    let s = this.rest + chunk;
    let hold = "";
    if (s.endsWith("\r")) {
      hold = "\r";
      s = s.slice(0, -1);
    }
    const parts = s.split(/\r\n|\n|\r/);
    this.rest = parts.pop()! + hold;
    for (const line of parts) this.onLine(line);
  }

  finish() {
    const last = this.rest.replace(/\r$/, "");
    this.rest = "";
    if (last) this.onLine(last);
  }
}

/** Convenience for small inputs and tests: parse a whole export into messages. */
export function parseWhatsAppChat(
  raw: string,
  forcedOrder?: DateOrder,
): ParsedChat {
  const messages: ChatMessage[] = [];
  const parser = new MessageParser((m) => messages.push(m), forcedOrder);
  const splitter = new LineSplitter((line) => parser.pushLine(line));
  splitter.push(raw);
  splitter.finish();
  parser.finish();
  return {
    messages,
    systemMessageCount: parser.systemMessageCount,
    dateOrder: parser.dateOrder,
  };
}

// ---------------------------------------------------------------------------
// Bounded counters & streaming median
// ---------------------------------------------------------------------------

/**
 * A frequency map that never grows past `cap` keys: when it does, the rarest
 * entries (count 1, then 2, …) are dropped until it's back to 70% of the cap.
 * Frequent words survive; one-off typos don't eat RAM.
 */
export class BoundedCounter {
  readonly map = new Map<string, number>();

  constructor(private readonly cap: number) {}

  add(key: string, by = 1) {
    this.map.set(key, (this.map.get(key) ?? 0) + by);
    if (this.map.size > this.cap) this.prune();
  }

  private prune() {
    const target = Math.floor(this.cap * 0.7);
    for (let threshold = 1; this.map.size > target; threshold++) {
      for (const [key, count] of this.map) {
        if (count <= threshold) this.map.delete(key);
      }
    }
  }

  top(limit: number): CountEntry[] {
    return topN(this.map, limit);
  }
}

// Response-time histogram (per user), fixed size regardless of chat length:
//   0–10 min   1-second buckets  (exact for the replies that matter most)
//   10–60 min  10-second buckets
//   1–6 h      1-minute buckets
const RESPONSE_BUCKETS = 1200;

function responseBucket(seconds: number): number {
  if (seconds < 600) return Math.max(0, Math.floor(seconds));
  if (seconds < 3600) return 600 + Math.floor((seconds - 600) / 10);
  return Math.min(RESPONSE_BUCKETS - 1, 900 + Math.floor((seconds - 3600) / 60));
}

function bucketSeconds(i: number): number {
  if (i < 600) return i;
  if (i < 900) return 600 + (i - 600) * 10 + 5;
  return 3600 + (i - 900) * 60 + 30;
}

function histValueAt(hist: Uint32Array, rank: number): number {
  let cumulative = 0;
  for (let i = 0; i < hist.length; i++) {
    cumulative += hist[i];
    if (cumulative > rank) return bucketSeconds(i);
  }
  return bucketSeconds(hist.length - 1);
}

/** Median in minutes from a response histogram with `n` samples. */
function histMedianMinutes(hist: Uint32Array, n: number): number | null {
  if (n === 0) return null;
  const lo = histValueAt(hist, Math.floor((n - 1) / 2));
  const hi = histValueAt(hist, Math.floor(n / 2));
  return (lo + hi) / 2 / 60;
}

// ---------------------------------------------------------------------------
// Statistics (streaming)
// ---------------------------------------------------------------------------

const MINUTE = 60_000;
const DAY_MS = 86_400_000;
const GLOBAL_WORD_CAP = 50_000;
const USER_WORD_CAP = 4_000;
const YEAR_WORD_CAP = 8_000;
const INSIGHT_USERS = 25;

function round(n: number, digits = 1): number {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
}

/** part / total as a percentage with one decimal; 0 when total is 0. */
export function safePct(part: number, total: number): number {
  return total > 0 && Number.isFinite(part) ? round((part / total) * 100) : 0;
}

function topN(counts: Map<string, number>, limit: number): CountEntry[] {
  return [...counts.entries()]
    .sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]))
    .slice(0, limit)
    .map(([value, count]) => ({ value, count }));
}

function increment<K>(map: Map<K, number>, key: K, by = 1) {
  map.set(key, (map.get(key) ?? 0) + by);
}

function buildHeatmap(
  dayCounts: Map<string, number>,
  firstTs: number,
  lastTs: number,
): YearHeatmap[] {
  const firstYear = new Date(firstTs).getUTCFullYear();
  const lastYear = new Date(lastTs).getUTCFullYear();
  const years: YearHeatmap[] = [];

  for (let year = firstYear; year <= lastYear; year++) {
    const days: HeatmapDay[] = [];
    let total = 0;
    let max = 0;
    const end = Date.UTC(year + 1, 0, 1);
    for (let t = Date.UTC(year, 0, 1); t < end; t += DAY_MS) {
      const date = dateKeyOf(t);
      const count = dayCounts.get(date) ?? 0;
      total += count;
      if (count > max) max = count;
      days.push({ date, count, weekday: new Date(t).getUTCDay() });
    }
    years.push({ year, total, max, days });
  }
  return years;
}

interface UserAcc {
  messageCount: number;
  wordCount: number;
  mediaCount: number;
  conversationsStarted: number;
  respHist: Uint32Array;
  respCount: number;
  respSumMin: number;
  textCount: number;
  chars: number;
  longest: number;
  night: number;
  laughs: number;
  questions: number;
  emojis: number;
  words: BoundedCounter;
  emojiCounts: Map<string, number>;
  perYear: Map<number, number>;
}

interface YearAcc {
  messages: number;
  users: Map<string, number>;
  words: BoundedCounter;
  emojis: Map<string, number>;
}

/**
 * Consumes messages one by one (in time order) and keeps only aggregates:
 * a day→count map (≈3,650 keys for 10 years), per-user response histograms,
 * bounded vocabularies, streak/silence trackers.
 */
export class StatsAccumulator {
  private readonly gapMs: number;
  private readonly topWordsLimit: number;
  private readonly topEmojisLimit: number;

  private users = new Map<string, UserAcc>();
  private years = new Map<number, YearAcc>();
  private dayCounts = new Map<string, number>();
  private words = new BoundedCounter(GLOBAL_WORD_CAP);
  private emojis = new Map<string, number>();
  private hourly = new Array<number>(24).fill(0);

  private total = 0;
  private totalWords = 0;
  private media = 0;
  private deleted = 0;
  private conversations = 0;
  private firstTs: number | null = null;
  private lastTs: number | null = null;
  private prev: { ts: number; author: string } | null = null;

  private longestGap = 0;
  private longestSilence: ChatStats["longestSilence"] = null;

  private lastDay: number | null = null;
  private streakDays = 0;
  private streakStart = "";
  private bestStreak: NonNullable<ChatStats["streak"]> | null = null;

  constructor(options: AnalyzeOptions = {}) {
    this.gapMs = (options.conversationGapMinutes ?? CONVERSATION_GAP_MIN) * MINUTE;
    this.topWordsLimit = options.topWordsLimit ?? 50;
    this.topEmojisLimit = options.topEmojisLimit ?? 30;
  }

  private user(name: string): UserAcc {
    let acc = this.users.get(name);
    if (!acc) {
      acc = {
        messageCount: 0,
        wordCount: 0,
        mediaCount: 0,
        conversationsStarted: 0,
        respHist: new Uint32Array(RESPONSE_BUCKETS),
        respCount: 0,
        respSumMin: 0,
        textCount: 0,
        chars: 0,
        longest: 0,
        night: 0,
        laughs: 0,
        questions: 0,
        emojis: 0,
        words: new BoundedCounter(USER_WORD_CAP),
        emojiCounts: new Map(),
        perYear: new Map(),
      };
      this.users.set(name, acc);
    }
    return acc;
  }

  private year(y: number): YearAcc {
    let acc = this.years.get(y);
    if (!acc) {
      acc = {
        messages: 0,
        users: new Map(),
        words: new BoundedCounter(YEAR_WORD_CAP),
        emojis: new Map(),
      };
      this.years.set(y, acc);
    }
    return acc;
  }

  add(msg: ChatMessage) {
    // Deleted placeholders aren't activity: drop them from every count.
    if (msg.isDeleted) {
      this.deleted++;
      return;
    }
    const ts = msg.timestamp;
    const yearNum = new Date(ts).getUTCFullYear();
    const acc = this.user(msg.author);
    const year = this.year(yearNum);

    this.total++;
    acc.messageCount++;
    increment(acc.perYear, yearNum);
    year.messages++;
    increment(year.users, msg.author);
    increment(this.dayCounts, msg.dateKey);
    this.hourly[msg.hour]++;
    if (msg.hour < 5) acc.night++;
    if (this.firstTs === null || ts < this.firstTs) this.firstTs = ts;
    if (this.lastTs === null || ts > this.lastTs) this.lastTs = ts;

    // Conversation openers, response times and silences. A reply slower than
    // the conversation gap is a new conversation, not a "response". Exports
    // are chronological; a rare out-of-order line counts as a 0 gap.
    const prev = this.prev;
    const gap = prev ? Math.max(0, ts - prev.ts) : Infinity;
    if (gap > this.gapMs) {
      acc.conversationsStarted++;
      this.conversations++;
    } else if (prev && prev.author !== msg.author) {
      acc.respHist[responseBucket(gap / 1000)]++;
      acc.respCount++;
      acc.respSumMin += gap / MINUTE;
    }
    if (prev && gap > this.longestGap) {
      this.longestGap = gap;
      this.longestSilence = {
        days: round(gap / DAY_MS, 2),
        from: isoOf(prev.ts),
        to: isoOf(ts),
      };
    }
    if (!prev || ts >= prev.ts) this.prev = { ts, author: msg.author };

    // Streak of consecutive active days.
    const day = Math.floor(ts / DAY_MS);
    if (this.lastDay === null || day > this.lastDay) {
      if (this.lastDay !== null && day === this.lastDay + 1) this.streakDays++;
      else {
        this.streakDays = 1;
        this.streakStart = msg.dateKey;
      }
      this.lastDay = day;
      if (!this.bestStreak || this.streakDays > this.bestStreak.days) {
        this.bestStreak = {
          days: this.streakDays,
          from: this.streakStart,
          to: msg.dateKey,
        };
      }
    }

    if (msg.isMedia) {
      this.media++;
      acc.mediaCount++;
      return;
    }

    const content = msg.content;
    acc.textCount++;
    acc.chars += content.length;
    if (content.length > acc.longest) acc.longest = content.length;
    if (LAUGH_PATTERN.test(content)) acc.laughs++;
    if (content.includes("?")) acc.questions++;

    const emojis = extractEmojis(content);
    acc.emojis += emojis.length;
    for (const e of emojis) {
      increment(this.emojis, e);
      increment(acc.emojiCounts, e);
      increment(year.emojis, e);
    }

    const { words, total } = extractWords(content);
    acc.wordCount += total;
    this.totalWords += total;
    for (const w of words) {
      this.words.add(w);
      acc.words.add(w);
      year.words.add(w);
    }
  }

  finish(
    systemMessageCount: number,
    dateOrder: DateOrder,
  ): { stats: ChatStats; insights: ChatInsights } {
    const total = this.total;
    const entries = [...this.users.entries()].sort(
      (x, y) => y[1].messageCount - x[1].messageCount,
    );

    const users: UserStats[] = entries.map(([name, a]) => {
      const median = histMedianMinutes(a.respHist, a.respCount);
      return {
        name,
        messageCount: a.messageCount,
        percentage: safePct(a.messageCount, total),
        wordCount: a.wordCount,
        mediaCount: a.mediaCount,
        conversationsStarted: a.conversationsStarted,
        conversationsStartedPercentage: safePct(
          a.conversationsStarted,
          this.conversations,
        ),
        avgResponseMinutes: a.respCount ? round(a.respSumMin / a.respCount) : null,
        medianResponseMinutes: median === null ? null : round(median),
        responseSamples: a.respCount,
      };
    });

    const opener = users.reduce<UserStats | null>(
      (best, u) =>
        !best || u.conversationsStarted > best.conversationsStarted ? u : best,
      null,
    );

    let peakDay: ChatStats["peakDay"] = null;
    for (const [date, count] of this.dayCounts) {
      if (!peakDay || count > peakDay.count) peakDay = { date, count };
    }

    const stats: ChatStats = {
      summary: {
        totalMessages: total,
        totalWords: this.totalWords,
        mediaMessages: this.media,
        deletedMessages: this.deleted,
        systemMessages: systemMessageCount,
        participants: users.length,
        totalConversations: this.conversations,
        firstMessageAt: this.firstTs === null ? null : isoOf(this.firstTs),
        lastMessageAt: this.lastTs === null ? null : isoOf(this.lastTs),
        activeDays: this.dayCounts.size,
        dateOrder,
      },
      users,
      topOpener:
        opener && opener.conversationsStarted > 0
          ? { name: opener.name, conversationsStarted: opener.conversationsStarted }
          : null,
      heatmap:
        this.firstTs === null || this.lastTs === null
          ? []
          : buildHeatmap(this.dayCounts, this.firstTs, this.lastTs),
      peakDay,
      longestSilence: this.longestSilence,
      streak: this.bestStreak,
      hourlyHistogram: this.hourly,
      topWords: this.words.top(this.topWordsLimit),
      topEmojis: topN(this.emojis, this.topEmojisLimit),
      moments: [],
    };

    return { stats, insights: this.buildInsights(entries) };
  }

  private buildInsights(entries: Array<[string, UserAcc]>): ChatInsights {
    // Catchphrases: TF-IDF across the regular participants' vocabularies.
    const regulars = entries.filter(([, a]) => a.textCount >= 20);
    const docFreq = new Map<string, number>();
    for (const [, a] of regulars) {
      for (const word of a.words.map.keys()) increment(docFreq, word);
    }
    const n = Math.max(1, regulars.length);

    const users: UserInsight[] = entries.slice(0, INSIGHT_USERS).map(([name, a]) => {
      const catchphrases = [...a.words.map.entries()]
        .filter(([, count]) => count >= 3)
        .map(([word, count]) => ({
          word,
          score: count * Math.log(1 + n / (docFreq.get(word) ?? 1)),
        }))
        .sort((x, y) => y.score - x.score)
        .slice(0, 6)
        .map((x) => x.word);
      return {
        name,
        textMessages: a.textCount,
        avgMessageLength: a.textCount ? Math.round(a.chars / a.textCount) : 0,
        longestMessageChars: a.longest,
        nightOwlPct: safePct(a.night, a.messageCount),
        laughPct: safePct(a.laughs, a.textCount),
        questionPct: safePct(a.questions, a.textCount),
        emojisPerMessage: a.textCount ? round(a.emojis / a.textCount, 2) : 0,
        topEmojis: topN(a.emojiCounts, 3).map((e) => e.value),
        catchphrases,
        perYear: Object.fromEntries(
          [...a.perYear.entries()].sort((x, y) => x[0] - y[0]),
        ),
      };
    });

    const activeDaysPerYear = new Map<number, number>();
    for (const date of this.dayCounts.keys()) {
      increment(activeDaysPerYear, Number(date.slice(0, 4)));
    }
    const years: YearInsight[] = [...this.years.entries()]
      .sort((x, y) => x[0] - y[0])
      .map(([year, y]) => ({
        year,
        messages: y.messages,
        activeDays: activeDaysPerYear.get(year) ?? 0,
        topUsers: topN(y.users, 5).map((u) => ({
          name: u.value,
          sharePct: safePct(u.count, y.messages),
        })),
        topWords: y.words.top(8).map((w) => w.value),
        topEmojis: topN(y.emojis, 3).map((e) => e.value),
      }));

    return { users, years };
  }
}
