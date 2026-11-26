/**
 * 9:16 story images (1080×1920) drawn with Canvas 2D — no dependencies.
 *
 * Text is drawn with direction "rtl" so the browser's bidi algorithm handles
 * mixed Hebrew/English/numbers, and with the same next/font families the
 * page uses (read from the --font-frank / --font-plex CSS variables).
 */

import { CRITIC_NAME } from "./shareText";

export const STORY_W = 1080;
export const STORY_H = 1920;
const PAD = 96;
const CONTENT_W = STORY_W - PAD * 2;

// Mirrors the palette in app/globals.css.
const C = {
  paper: "#edefe6",
  card: "#ffffff",
  ink: "#0f2a22",
  inkSoft: "#4e6159",
  line: "#d5dbd0",
  roast: "#e2336b",
  marker: "#f4de52",
  bubble: "#dcf5d0",
  heat0: "#e1e6dc",
};
export const SERIES_HEX = [
  "#2a78d6",
  "#eb6834",
  "#1baf7a",
  "#eda100",
  "#e87ba4",
  "#008300",
];
export const OTHER_HEX = "#9aa59f";

export type StoryCard =
  | {
      kind: "talk";
      rows: Array<{ name: string; pct: number; color: string }>;
      total: number;
    }
  | {
      kind: "participant";
      name: string;
      emoji: string;
      title: string;
      description: string;
      quote: string | null;
      stat: string | null;
    }
  | {
      kind: "verdict";
      groupTitle: string;
      score: number;
      label: string;
      text: string;
    };

// ---------------------------------------------------------------------------
// Fonts & text helpers
// ---------------------------------------------------------------------------

function fontFamily(variable: string, fallback: string): string {
  if (typeof document === "undefined") return fallback;
  const value = getComputedStyle(document.documentElement)
    .getPropertyValue(variable)
    .trim();
  return value ? `${value}, ${fallback}` : fallback;
}

async function loadFonts(display: string, sans: string) {
  if (typeof document === "undefined" || !document.fonts) return;
  const sample = "אבגדה abc 123";
  await Promise.all(
    [
      `900 100px ${display}`,
      `700 100px ${display}`,
      `400 100px ${display}`,
      `400 40px ${sans}`,
      `600 40px ${sans}`,
    ].map((f) => document.fonts.load(f, sample).catch(() => [])),
  );
  await document.fonts.ready;
}

function wrap(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines = Infinity,
): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split(/\n+/)) {
    let line = "";
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (ctx.measureText(next).width <= maxWidth || !line) line = next;
      else {
        lines.push(line);
        line = word;
      }
    }
    if (line) lines.push(line);
  }
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines);
    let last = kept[maxLines - 1];
    while (last && ctx.measureText(`${last}…`).width > maxWidth)
      last = last.split(" ").slice(0, -1).join(" ");
    kept[maxLines - 1] = `${last}…`;
    return kept;
  }
  return lines;
}

/** Draw wrapped right-aligned text; returns the y after the last line. */
function drawText(
  ctx: CanvasRenderingContext2D,
  text: string,
  opts: {
    y: number;
    font: string;
    color: string;
    lineHeight: number;
    maxWidth?: number;
    maxLines?: number;
    x?: number;
    align?: CanvasTextAlign;
  },
): number {
  ctx.font = opts.font;
  ctx.fillStyle = opts.color;
  ctx.textAlign = opts.align ?? "right";
  const lines = wrap(ctx, text, opts.maxWidth ?? CONTENT_W, opts.maxLines);
  let y = opts.y;
  for (const line of lines) {
    ctx.fillText(line, opts.x ?? STORY_W - PAD, y);
    y += opts.lineHeight;
  }
  return y;
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fill();
}

// ---------------------------------------------------------------------------
// Templates
// ---------------------------------------------------------------------------

function frame(
  ctx: CanvasRenderingContext2D,
  dark: boolean,
  fonts: { display: string; sans: string },
) {
  ctx.fillStyle = dark ? C.ink : C.paper;
  ctx.fillRect(0, 0, STORY_W, STORY_H);
  ctx.direction = "rtl";
  ctx.textBaseline = "alphabetic";

  // Brand header: "ג" avatar + name, like the chat header in the app.
  ctx.fillStyle = C.roast;
  ctx.beginPath();
  ctx.arc(STORY_W - PAD - 40, PAD + 40, 40, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#fff";
  ctx.font = `700 44px ${fonts.display}`;
  ctx.textAlign = "center";
  ctx.fillText("ג", STORY_W - PAD - 40, PAD + 56);
  drawText(ctx, `מה ${CRITIC_NAME} חושב`, {
    y: PAD + 54,
    x: STORY_W - PAD - 104,
    font: `700 40px ${fonts.display}`,
    color: dark ? C.paper : C.ink,
    lineHeight: 50,
  });

  // Footer watermark.
  drawText(ctx, `מה ${CRITIC_NAME} חושב על הצ׳אט שלכם?`, {
    y: STORY_H - PAD,
    x: STORY_W / 2,
    align: "center",
    font: `500 34px ${fonts.sans}`,
    color: dark ? "rgba(255,255,255,0.55)" : C.inkSoft,
    lineHeight: 44,
  });
}

function drawTalk(
  ctx: CanvasRenderingContext2D,
  card: Extract<StoryCard, { kind: "talk" }>,
  f: { display: string; sans: string },
) {
  frame(ctx, false, f);
  let y = drawText(ctx, "מי מדבר", {
    y: 380,
    font: `900 150px ${f.display}`,
    color: C.ink,
    lineHeight: 160,
  });
  y = drawText(
    ctx,
    `${card.total.toLocaleString("he-IL")} הודעות. ככה הן מתחלקות.`,
    {
      y: y - 10,
      font: `400 44px ${f.sans}`,
      color: C.inkSoft,
      lineHeight: 60,
    },
  );

  const rows = card.rows.slice(0, 8);
  const max = Math.max(1, ...rows.map((r) => r.pct));
  const rowH = Math.min(150, (STORY_H - y - 320) / Math.max(1, rows.length));
  y += 60;
  for (const row of rows) {
    drawText(ctx, row.name, {
      y: y + 44,
      font: `600 46px ${f.sans}`,
      color: C.ink,
      lineHeight: 50,
      maxWidth: CONTENT_W - 220,
      maxLines: 1,
    });
    ctx.font = `700 60px ${f.display}`;
    ctx.direction = "ltr";
    ctx.textAlign = "left";
    ctx.fillStyle = C.ink;
    ctx.fillText(`${row.pct}%`, PAD, y + 50);
    ctx.direction = "rtl";

    ctx.fillStyle = C.heat0;
    roundRect(ctx, PAD, y + 72, CONTENT_W, 28, 14);
    ctx.fillStyle = row.color;
    const w = Math.max(28, (row.pct / max) * CONTENT_W);
    roundRect(ctx, STORY_W - PAD - w, y + 72, w, 28, 14);
    y += rowH;
  }
}

function drawParticipant(
  ctx: CanvasRenderingContext2D,
  card: Extract<StoryCard, { kind: "participant" }>,
  f: { display: string; sans: string },
) {
  frame(ctx, false, f);

  ctx.fillStyle = C.card;
  roundRect(ctx, PAD - 24, 300, CONTENT_W + 48, STORY_H - 300 - 260, 56);

  // Emoji medallion.
  ctx.fillStyle = C.paper;
  ctx.beginPath();
  ctx.arc(STORY_W / 2, 520, 150, 0, Math.PI * 2);
  ctx.fill();
  ctx.font = `170px ${f.sans}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(card.emoji, STORY_W / 2, 530);
  ctx.textBaseline = "alphabetic";

  const inner = CONTENT_W - 80;
  const x = STORY_W - PAD - 40;
  let y = drawText(ctx, card.name, {
    y: 760,
    x: STORY_W / 2,
    align: "center",
    font: `600 48px ${f.sans}`,
    color: C.inkSoft,
    lineHeight: 60,
    maxLines: 1,
    maxWidth: inner,
  });
  if (card.stat) {
    y = drawText(ctx, card.stat, {
      y,
      x: STORY_W / 2,
      align: "center",
      font: `400 36px ${f.sans}`,
      color: C.inkSoft,
      lineHeight: 50,
      maxWidth: inner,
    });
  }
  y = drawText(ctx, card.title, {
    y: y + 70,
    x: STORY_W / 2,
    align: "center",
    font: `900 96px ${f.display}`,
    color: C.ink,
    lineHeight: 108,
    maxLines: 3,
    maxWidth: inner,
  });
  y = drawText(ctx, card.description, {
    y: y + 30,
    x,
    font: `400 44px ${f.sans}`,
    color: C.inkSoft,
    lineHeight: 66,
    maxLines: card.quote ? 6 : 9,
    maxWidth: inner,
  });

  if (card.quote) {
    ctx.font = `500 46px ${f.display}`;
    const lines = wrap(ctx, `״${card.quote}״`, inner - 80, 4);
    const h = lines.length * 64 + 60;
    const top = Math.min(y + 40, STORY_H - 300 - h - 40);
    ctx.fillStyle = C.bubble;
    roundRect(ctx, PAD + 16, top, CONTENT_W - 32, h, 36);
    ctx.fillStyle = C.ink;
    ctx.textAlign = "right";
    lines.forEach((line, i) => ctx.fillText(line, x - 24, top + 76 + i * 64));
  }
}

function drawVerdict(
  ctx: CanvasRenderingContext2D,
  card: Extract<StoryCard, { kind: "verdict" }>,
  f: { display: string; sans: string },
) {
  frame(ctx, true, f);
  let y = drawText(ctx, card.groupTitle, {
    y: 380,
    font: `700 64px ${f.display}`,
    color: "rgba(255,255,255,0.75)",
    lineHeight: 78,
    maxLines: 2,
  });
  y = drawText(ctx, "פסק הדין", {
    y: y + 60,
    font: `400 48px ${f.sans}`,
    color: "rgba(255,255,255,0.6)",
    lineHeight: 60,
  });

  // "87/100" reads left-to-right as one unit, aligned to the right edge.
  const score = String(card.score);
  const scoreFont = `900 420px ${f.display}`;
  const outOfFont = `700 90px ${f.display}`;
  ctx.direction = "ltr";
  ctx.textAlign = "left";
  ctx.font = scoreFont;
  const scoreW = ctx.measureText(score).width;
  ctx.font = outOfFont;
  const outOfW = ctx.measureText("/100").width;
  const x0 = STORY_W - PAD - scoreW - outOfW;
  ctx.font = scoreFont;
  ctx.fillStyle = C.paper;
  ctx.fillText(score, x0, y + 330);
  ctx.font = outOfFont;
  ctx.fillStyle = "rgba(255,255,255,0.5)";
  ctx.fillText("/100", x0 + scoreW, y + 330);
  ctx.direction = "rtl";
  y += 420;

  // Score bar.
  ctx.fillStyle = "rgba(255,255,255,0.12)";
  roundRect(ctx, PAD, y, CONTENT_W, 20, 10);
  ctx.fillStyle = C.marker;
  const w = Math.max(20, (card.score / 100) * CONTENT_W);
  roundRect(ctx, STORY_W - PAD - w, y, w, 20, 10);

  // Label pill.
  ctx.font = `600 50px ${f.sans}`;
  const labelW = Math.min(CONTENT_W, ctx.measureText(card.label).width + 80);
  ctx.fillStyle = C.roast;
  roundRect(ctx, STORY_W - PAD - labelW, y + 80, labelW, 90, 45);
  ctx.fillStyle = "#fff";
  ctx.textAlign = "center";
  ctx.fillText(card.label, STORY_W - PAD - labelW / 2, y + 142);

  drawText(ctx, card.text, {
    y: y + 280,
    font: `400 54px ${f.display}`,
    color: C.paper,
    lineHeight: 84,
    maxLines: 8,
  });
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export async function renderStory(card: StoryCard): Promise<Blob> {
  const fonts = {
    display: fontFamily("--font-frank", '"Times New Roman", serif'),
    sans: fontFamily("--font-plex", "system-ui, sans-serif"),
  };
  await loadFonts(fonts.display, fonts.sans);

  const canvas = document.createElement("canvas");
  canvas.width = STORY_W;
  canvas.height = STORY_H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas is not supported.");

  if (card.kind === "talk") drawTalk(ctx, card, fonts);
  else if (card.kind === "participant") drawParticipant(ctx, card, fonts);
  else drawVerdict(ctx, card, fonts);

  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("toBlob failed"))),
      "image/png",
    ),
  );
}

/** Share the image via the native sheet when possible; otherwise download it. */
export async function shareOrDownload(blob: Blob, filename: string) {
  const file = new File([blob], filename, { type: "image/png" });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: `מה ${CRITIC_NAME} חושב` });
      return "shared" as const;
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError")
        return "cancelled" as const;
    }
  }
  downloadBlob(blob, filename);
  return "downloaded" as const;
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
