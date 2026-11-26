/**
 * "Time capsule" sampler: picks the most telling messages of a chat in a
 * single streaming pass with bounded memory, then assembles the compact
 * payload the AI step needs (a numeric digest + labelled message blocks).
 *
 * Collected while streaming (all bounded, regardless of chat length):
 *   - the opening of the chat
 *   - drama bursts: 15+ messages within 3 minutes (top 25, min-heap)
 *   - late-night threads, 00:00–05:00 (top 5)
 *   - the busiest days (top 8)
 *   - the longest silences, with what came right before and after (top 3)
 *   - era snapshots: a reservoir of conversation slices per calendar year
 *   - hall-of-fame rants: the 20 longest messages
 *   - signature quotes: the most "intense" messages per person per year
 *
 * Pure TypeScript — runs in the Web Worker. The raw chat never leaves the
 * device; only this payload (≤ ~150 KB, contacts redacted) is sent.
 */

import type { RelationshipCategory } from "./categories";
import {
  extractEmojis,
  isLaugh,
  safePct,
  type ChatInsights,
  type ChatMessage,
  type ChatMoment,
  type ChatStats,
} from "./whatsappParser";

// ---------------------------------------------------------------------------
// Types & limits (shared with the API route's validation)
// ---------------------------------------------------------------------------

export const MAX_PARTICIPANTS = 15;
export const MAX_LINE_CHARS = 280;
export const MAX_RANT_CHARS = 600;
export const MAX_TOTAL_LINES = 1500;
export const MAX_BLOCKS = 120;
/** Characters of message text across all blocks (~150 KB of JSON at most). */
export const SAMPLE_CHAR_BUDGET = 60_000;

export const BLOCK_KINDS = [
  "opening",
  "burst",
  "late_night",
  "peak_day",
  "silence",
  "era",
  "rants",
  "signatures",
] as const;
export type BlockKind = (typeof BLOCK_KINDS)[number];

export interface SampleLine {
  /** "YYYY-MM-DD HH:mm" wall-clock. */
  t: string;
  author: string;
  text: string;
}

export interface SampleBlock {
  kind: BlockKind;
  title: string;
  lines: SampleLine[];
}

export type Digest = ReturnType<typeof buildDigest>;

export interface AIPayload {
  category: RelationshipCategory;
  groupName?: string;
  participants: string[];
  digest: Digest;
  blocks: SampleBlock[];
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const MINUTE = 60_000;
const DAY_MS = 86_400_000;
const CONVERSATION_GAP_MS = 6 * 60 * MINUTE;

function formatTime(ts: number): string {
  return new Date(ts).toISOString().slice(0, 16).replace("T", " ");
}

export function redact(text: string): string {
  return text
    .replace(/(https?:\/\/|www\.)\S+/gi, "[קישור]")
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, "[מייל]")
    .replace(/\+?\d[\d\s-]{7,}\d/g, "[טלפון]");
}

export function cleanForSample(content: string, max = MAX_LINE_CHARS): string {
  const flat = redact(content)
    .replace(/\s*\n\s*/g, " / ")
    .trim();
  return flat.length > max ? `${flat.slice(0, max)}…` : flat;
}

/** How "juicy" a message is: emotion, laughter, punctuation, length. */
function intensity(m: ChatMessage): number {
  const c = m.content;
  let score = 0;
  score += Math.min(c.match(/[!?]/g)?.length ?? 0, 6);
  score += Math.min(extractEmojis(c).length, 6) * 0.7;
  if (isLaugh(c)) score += 2;
  if (
    /(סליחה|מצטער|מצטערת|אוהב|אוהבת|כועס|כועסת|נמאס|די כבר|למה את|למה אתה|נעלבתי|פגעת|sorry|love you|hate|seriously)/i.test(
      c,
    )
  )
    score += 4;
  if (m.hour < 5) score += 1.5;
  score += Math.min(c.length / 120, 3);
  return score;
}

/** Deterministic pseudo-random generator so the same chat yields the same sample. */
function seededRandom(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

/** Keeps the k highest-scoring items (binary min-heap). */
class TopK<T> {
  private heap: Array<{ item: T; score: number }> = [];

  constructor(private readonly k: number) {}

  push(item: T, score: number) {
    const h = this.heap;
    if (h.length < this.k) {
      h.push({ item, score });
      let i = h.length - 1;
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (h[p].score <= h[i].score) break;
        [h[p], h[i]] = [h[i], h[p]];
        i = p;
      }
    } else if (score > h[0].score) {
      h[0] = { item, score };
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < h.length && h[l].score < h[m].score) m = l;
        if (r < h.length && h[r].score < h[m].score) m = r;
        if (m === i) break;
        [h[m], h[i]] = [h[i], h[m]];
        i = m;
      }
    }
  }

  /** Best first. */
  values(): T[] {
    return [...this.heap].sort((a, b) => b.score - a.score).map((e) => e.item);
  }
}

interface TimedLine extends SampleLine {
  ts: number;
}

function countAuthors(lines: TimedLine[], into = new Map<string, number>()) {
  for (const l of lines) into.set(l.author, (into.get(l.author) ?? 0) + 1);
  return into;
}

function rankAuthors(authors: Map<string, number>): string[] {
  return [...authors.entries()].sort((a, b) => b[1] - a[1]).map(([n]) => n);
}

// ---------------------------------------------------------------------------
// Streaming sampler
// ---------------------------------------------------------------------------

const OPENING_LINES = 12;
const RING_SIZE = 15;
const BURST_WINDOW_MS = 3 * MINUTE;
const BURST_MIN = 15;
const BURST_LINES = 40;
const MAX_BURSTS = 25;
const NIGHT_END_HOUR = 5;
const NIGHT_GAP_MS = 30 * MINUTE;
const NIGHT_MIN = 8;
const NIGHT_LINES = 30;
const MAX_NIGHTS = 5;
const DAY_LINES = 25;
const MAX_PEAK_DAYS = 8;
const SILENCE_CONTEXT = 6;
const MAX_SILENCES = 3;
const ERA_SLICES = 6;
const ERA_SLICE_LINES = 8;
const MAX_RANTS = 20;
const RANT_MIN_CHARS = 160;
const QUOTES_PER_USER_YEAR = 3;
const QUOTES_PER_USER = 10;

interface Burst {
  startTs: number;
  endTs: number;
  count: number;
  peak: number;
  lines: TimedLine[];
  authors: Map<string, number>;
}

interface NightThread {
  startTs: number;
  lastTs: number;
  count: number;
  lines: TimedLine[];
  authors: Map<string, number>;
}

interface DayBucket {
  date: string;
  count: number;
  lines: TimedLine[];
}

interface Silence {
  gap: number;
  fromTs: number;
  toTs: number;
  before: TimedLine[];
  after: TimedLine[];
}

interface EraSlice {
  lines: TimedLine[];
}

export class ContextSampler {
  private opening: TimedLine[] = [];
  private ring: TimedLine[] = [];
  private prevTs: number | null = null;
  private rand = seededRandom(0x5eed);

  private window: number[] = [];
  private windowHead = 0;
  private burst: Burst | null = null;
  private bursts = new TopK<Burst>(MAX_BURSTS);

  private night: NightThread | null = null;
  private nights = new TopK<NightThread>(MAX_NIGHTS);

  private day: DayBucket | null = null;
  private days = new TopK<DayBucket>(MAX_PEAK_DAYS);

  private silences = new TopK<Silence>(MAX_SILENCES);
  private collecting: Silence[] = [];

  private eras = new Map<number, { seen: number; slices: EraSlice[] }>();
  private activeSlice: EraSlice | null = null;

  private rants = new TopK<TimedLine>(MAX_RANTS);
  private quotes = new Map<string, Map<number, TopK<TimedLine>>>();

  /** Feed every non-deleted message, in time order. */
  add(m: ChatMessage) {
    const ts = m.timestamp;
    const gap = this.prevTs === null ? Infinity : Math.max(0, ts - this.prevTs);
    const text = !m.isMedia && m.content.trim() ? m.content : null;
    const line: TimedLine | null = text
      ? { ts, t: formatTime(ts), author: m.author, text: cleanForSample(text) }
      : null;
    const year = new Date(ts).getUTCFullYear();

    if (line && this.opening.length < OPENING_LINES) this.opening.push(line);

    this.trackBurst(m, line);
    this.trackNight(m, line);
    this.trackDay(m, line);

    // Silences: remember what came right before, then collect what follows.
    if (this.prevTs !== null && gap > DAY_MS) {
      const s: Silence = {
        gap,
        fromTs: this.prevTs,
        toTs: ts,
        before: this.ring.slice(-SILENCE_CONTEXT),
        after: [],
      };
      this.silences.push(s, gap);
      this.collecting.push(s);
    }
    if (line && this.collecting.length) {
      for (const s of this.collecting) s.after.push(line);
      this.collecting = this.collecting.filter(
        (s) => s.after.length < SILENCE_CONTEXT,
      );
    }

    // Era snapshots: reservoir-sample conversation openings per year.
    if (gap > CONVERSATION_GAP_MS) {
      let era = this.eras.get(year);
      if (!era) {
        era = { seen: 0, slices: [] };
        this.eras.set(year, era);
      }
      era.seen++;
      const slice: EraSlice = { lines: [] };
      if (era.slices.length < ERA_SLICES) {
        era.slices.push(slice);
        this.activeSlice = slice;
      } else {
        const j = Math.floor(this.rand() * era.seen);
        if (j < ERA_SLICES) {
          era.slices[j] = slice;
          this.activeSlice = slice;
        } else this.activeSlice = null;
      }
    }
    if (line && this.activeSlice) {
      this.activeSlice.lines.push(line);
      if (this.activeSlice.lines.length >= ERA_SLICE_LINES) this.activeSlice = null;
    }

    if (text && line) {
      // Hall of fame: the longest monologues.
      if (text.length >= RANT_MIN_CHARS) {
        this.rants.push(
          { ...line, text: cleanForSample(text, MAX_RANT_CHARS) },
          text.length,
        );
      }
      // Signature quotes: the most telling short messages per person per year.
      if (text.length >= 15 && text.length <= 220) {
        let byYear = this.quotes.get(m.author);
        if (!byYear) {
          byYear = new Map();
          this.quotes.set(m.author, byYear);
        }
        let top = byYear.get(year);
        if (!top) {
          top = new TopK<TimedLine>(QUOTES_PER_USER_YEAR);
          byYear.set(year, top);
        }
        top.push(line, intensity(m) + this.rand() * 0.5);
      }
    }

    if (line) {
      this.ring.push(line);
      if (this.ring.length > RING_SIZE) this.ring.shift();
    }
    if (this.prevTs === null || ts > this.prevTs) this.prevTs = ts;
  }

  private trackBurst(m: ChatMessage, line: TimedLine | null) {
    const ts = m.timestamp;
    this.window.push(ts);
    while (ts - this.window[this.windowHead] > BURST_WINDOW_MS) this.windowHead++;
    if (this.windowHead > 4096) {
      this.window = this.window.slice(this.windowHead);
      this.windowHead = 0;
    }
    const inWindow = this.window.length - this.windowHead;

    if (this.burst && inWindow < BURST_MIN) this.closeBurst();
    if (inWindow < BURST_MIN) return;

    if (!this.burst) {
      const start = this.window[this.windowHead];
      const lines = this.ring.filter((l) => l.ts >= start);
      this.burst = {
        startTs: start,
        endTs: ts,
        count: inWindow - 1,
        peak: 0,
        lines,
        authors: countAuthors(lines),
      };
    }
    const b = this.burst;
    b.count++;
    b.endTs = ts;
    b.peak = Math.max(b.peak, inWindow / (BURST_WINDOW_MS / MINUTE));
    b.authors.set(m.author, (b.authors.get(m.author) ?? 0) + 1);
    if (line && b.lines.length < BURST_LINES) b.lines.push(line);
  }

  private closeBurst() {
    const b = this.burst;
    this.burst = null;
    if (b && b.lines.length) this.bursts.push(b, b.count + 5 * b.peak);
  }

  private trackNight(m: ChatMessage, line: TimedLine | null) {
    if (m.hour >= NIGHT_END_HOUR) {
      this.closeNight();
      return;
    }
    if (this.night && m.timestamp - this.night.lastTs > NIGHT_GAP_MS) this.closeNight();
    if (!this.night) {
      this.night = {
        startTs: m.timestamp,
        lastTs: m.timestamp,
        count: 0,
        lines: [],
        authors: new Map(),
      };
    }
    const n = this.night;
    n.count++;
    n.lastTs = m.timestamp;
    n.authors.set(m.author, (n.authors.get(m.author) ?? 0) + 1);
    if (line && n.lines.length < NIGHT_LINES) n.lines.push(line);
  }

  private closeNight() {
    const n = this.night;
    this.night = null;
    if (n && n.count >= NIGHT_MIN && n.authors.size >= 2 && n.lines.length) {
      this.nights.push(n, n.count);
    }
  }

  private trackDay(m: ChatMessage, line: TimedLine | null) {
    if (!this.day || this.day.date !== m.dateKey) {
      this.closeDay();
      this.day = { date: m.dateKey, count: 0, lines: [] };
    }
    this.day.count++;
    if (line && this.day.lines.length < DAY_LINES) this.day.lines.push(line);
  }

  private closeDay() {
    const d = this.day;
    this.day = null;
    if (d && d.lines.length) this.days.push(d, d.count);
  }

  /** Close open trackers and assemble the labelled blocks within the budget. */
  finish(
    insights: ChatInsights,
    participants: string[],
  ): { blocks: SampleBlock[]; moments: ChatMoment[] } {
    this.closeBurst();
    this.closeNight();
    this.closeDay();

    const blocks: SampleBlock[] = [];
    const seen = new Set<string>();
    let totalLines = 0;
    let totalChars = 0;

    /** Add a block, skipping lines already used and stopping at the char budget. */
    const addBlock = (
      kind: BlockKind,
      title: string,
      lines: TimedLine[],
      budget: number,
    ) => {
      const out: SampleLine[] = [];
      let used = 0;
      for (const l of lines) {
        const key = `${l.t}|${l.author}|${l.text}`;
        if (seen.has(key)) continue;
        const cost = l.text.length + l.author.length + 20;
        if (
          used + cost > budget ||
          totalChars + cost > SAMPLE_CHAR_BUDGET ||
          totalLines >= MAX_TOTAL_LINES
        )
          break;
        seen.add(key);
        out.push({ t: l.t, author: l.author, text: l.text });
        used += cost;
        totalLines++;
        totalChars += cost;
      }
      if (out.length && blocks.length < MAX_BLOCKS) blocks.push({ kind, title, lines: out });
    };
    const span = (from: number, to: number) =>
      `${formatTime(from)}–${formatTime(to).slice(11)}`;

    addBlock("opening", "פתיחת הצ'אט — ההודעות הראשונות", this.opening, 3_000);

    // Bursts: most intense first, each gets an equal share of the budget.
    const bursts = this.bursts.values();
    for (const b of bursts) {
      addBlock(
        "burst",
        `פרץ הודעות · ${span(b.startTs, b.endTs)} · ${b.count} הודעות · שיא ${Math.round(b.peak * 10) / 10} לדקה · ${rankAuthors(b.authors).slice(0, 5).join(", ")}`,
        b.lines,
        Math.max(900, 18_000 / Math.max(1, bursts.length)),
      );
    }

    const nights = this.nights.values();
    for (const n of nights) {
      addBlock(
        "late_night",
        `שיחת לילה · ${span(n.startTs, n.lastTs)} · ${n.count} הודעות · ${rankAuthors(n.authors).slice(0, 5).join(", ")}`,
        n.lines,
        Math.max(900, 6_000 / Math.max(1, nights.length)),
      );
    }

    const days = this.days.values();
    for (const d of days) {
      addBlock(
        "peak_day",
        `יום שיא · ${d.date} · ${d.count} הודעות באותו יום`,
        d.lines,
        Math.max(700, 5_000 / Math.max(1, days.length)),
      );
    }

    for (const s of this.silences.values()) {
      addBlock(
        "silence",
        `שתיקה של ${Math.round(s.gap / DAY_MS)} ימים · מ-${formatTime(s.fromTs).slice(0, 10)} עד ${formatTime(s.toTs).slice(0, 10)} (לפני ואחרי)`,
        [...s.before, ...s.after],
        1_500,
      );
    }

    // Era snapshots, labelled early / middle / recent for multi-year chats.
    const years = [...this.eras.keys()].sort((a, b) => a - b);
    const eraLabel = (i: number) => {
      if (years.length < 3) return "";
      const third = i / years.length;
      return third < 1 / 3 ? "התקופה המוקדמת · " : third < 2 / 3 ? "אמצע הדרך · " : "התקופה האחרונה · ";
    };
    years.forEach((year, i) => {
      const lines = this.eras
        .get(year)!
        .slices.flatMap((s) => s.lines)
        .sort((a, b) => a.ts - b.ts);
      addBlock(
        "era",
        `${eraLabel(i)}שנת ${year} — שיחות רגילות מהשנה הזאת`,
        lines,
        Math.max(800, 14_000 / years.length),
      );
    });

    addBlock(
      "rants",
      "היכל התהילה — ההודעות הארוכות ביותר בכל הצ'אט",
      this.rants.values(),
      6_000,
    );

    // Signature quotes: up to 10 per person, spread across the years.
    const catchphrases = new Map(insights.users.map((u) => [u.name, u.catchphrases]));
    for (const name of participants) {
      const byYear = this.quotes.get(name);
      if (!byYear) continue;
      const all = [...byYear.entries()]
        .sort((a, b) => a[0] - b[0])
        .flatMap(([, top]) => top.values());
      const step = all.length / QUOTES_PER_USER;
      const picked =
        all.length <= QUOTES_PER_USER
          ? all
          : Array.from({ length: QUOTES_PER_USER }, (_, i) => all[Math.floor(i * step)]);
      const phrases = catchphrases.get(name) ?? [];
      addBlock(
        "signatures",
        `ציטוטים מייצגים של ${name}${phrases.length ? ` · מילים שרק הוא/היא משתמש/ת בהן: ${phrases.join(", ")}` : ""}`,
        picked,
        Math.max(500, 9_000 / Math.max(1, participants.length)),
      );
    }

    // Moments for the UI card: the strongest bursts + late-night threads.
    const moments: ChatMoment[] = [
      ...bursts.slice(0, 6).map<ChatMoment>((b) => ({
        kind: "burst",
        startTs: b.startTs,
        endTs: b.endTs,
        date: formatTime(b.startTs).slice(0, 10),
        count: b.count,
        participants: rankAuthors(b.authors),
        peakPerMinute: Math.round(b.peak * 10) / 10,
      })),
      ...nights.slice(0, 3).map<ChatMoment>((n) => ({
        kind: "late_night",
        startTs: n.startTs,
        endTs: n.lastTs,
        date: formatTime(n.startTs).slice(0, 10),
        count: n.count,
        participants: rankAuthors(n.authors),
        peakPerMinute:
          Math.round((n.count / Math.max(1, (n.lastTs - n.startTs) / MINUTE)) * 10) / 10,
      })),
    ].sort((a, b) => a.startTs - b.startTs);

    return { blocks, moments };
  }
}

// ---------------------------------------------------------------------------
// Digest & payload
// ---------------------------------------------------------------------------

export function buildDigest(
  stats: ChatStats,
  insights: ChatInsights,
  participants: string[],
) {
  const details = new Map(insights.users.map((u) => [u.name, u]));
  const users = stats.users
    .filter((u) => participants.includes(u.name))
    .map((u) => {
      const d = details.get(u.name);
      return {
        name: u.name,
        messages: u.messageCount,
        sharePct: u.percentage,
        words: u.wordCount,
        media: u.mediaCount,
        conversationsStarted: u.conversationsStarted,
        conversationsStartedPct: u.conversationsStartedPercentage,
        medianResponseMin: u.medianResponseMinutes,
        avgMessageLength: d?.avgMessageLength ?? 0,
        longestMessageChars: d?.longestMessageChars ?? 0,
        nightOwlPct: d?.nightOwlPct ?? 0,
        laughPct: d?.laughPct ?? 0,
        questionPct: d?.questionPct ?? 0,
        emojisPerMessage: d?.emojisPerMessage ?? 0,
        topEmojis: d?.topEmojis ?? [],
        catchphrases: d?.catchphrases ?? [],
        messagesPerYear: d?.perYear ?? {},
      };
    });

  const hist = stats.hourlyHistogram;
  const total = hist.reduce((s, v) => s + v, 0);
  const peakHour = total ? hist.indexOf(Math.max(...hist)) : null;
  const yearsSpan = insights.years.length;

  // Monthly detail only for short chats; long chats get the yearly evolution.
  let monthlyMessages: Record<string, number> | undefined;
  if (yearsSpan <= 2) {
    monthlyMessages = {};
    for (const year of stats.heatmap) {
      for (const day of year.days) {
        if (!day.count) continue;
        const month = day.date.slice(0, 7);
        monthlyMessages[month] = (monthlyMessages[month] ?? 0) + day.count;
      }
    }
  }

  return {
    summary: stats.summary,
    span: {
      years: yearsSpan,
      firstYear: insights.years[0]?.year ?? null,
      lastYear: insights.years[yearsSpan - 1]?.year ?? null,
    },
    otherParticipantsCount: Math.max(0, stats.users.length - participants.length),
    users,
    topOpener: stats.topOpener,
    peakDay: stats.peakDay,
    longestSilence: stats.longestSilence,
    longestStreak: stats.streak ?? null,
    peakHour,
    nightMessagesPct: safePct(hist.slice(0, 5).reduce((s, v) => s + v, 0), total),
    hourlyHistogram: hist,
    yearly: yearsSpan > 1 ? insights.years : undefined,
    monthlyMessages,
    topWords: stats.topWords.slice(0, 25).map((w) => [w.value, w.count]),
    topEmojis: stats.topEmojis.slice(0, 12).map((e) => [e.value, e.count]),
  };
}

export function buildAIPayload(input: {
  stats: ChatStats;
  insights: ChatInsights;
  blocks: SampleBlock[];
  participants: string[];
  category: RelationshipCategory;
  groupName?: string;
}): AIPayload {
  const { stats, insights, blocks, participants, category, groupName } = input;
  return {
    category,
    groupName: groupName?.trim() || undefined,
    participants,
    digest: buildDigest(stats, insights, participants),
    blocks,
  };
}
