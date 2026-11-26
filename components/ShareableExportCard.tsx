"use client";

import type { CSSProperties, Ref } from "react";
import { heatLevel } from "@/components/result/Charts";
import { CATEGORY_LABELS } from "@/lib/categories";
import { formatNumber } from "@/lib/format";
import type { AIReport } from "@/lib/openaiAnalyzer";
import type { AnalysisResult } from "@/lib/resultStore";
import { CRITIC_NAME } from "@/lib/shareText";
import { OTHER_HEX, SERIES_HEX } from "@/lib/storyCanvas";
import { safePct, type YearHeatmap } from "@/lib/whatsappParser";

export const EXPORT_WIDTH = 1080;
export const EXPORT_HEIGHT = 1920;

const INK = "#f5f2ff";
const INK_SOFT = "rgba(245, 242, 255, 0.68)";
const HEAT = ["rgba(255, 255, 255, 0.08)", "#4b2c8f", "#7a3fd0", "#b45be6", "#f3a6ff"];
const MAX_SLICES = 5;
const ROAST_LINE_HEIGHT = 1.42;
/** Text height the roast tile has left when the title takes two lines. */
const ROAST_MAX_HEIGHT = 650;

// Translucent fills over the background glows. A real backdrop-filter isn't
// used because image capture doesn't reliably reproduce it.
const glass: CSSProperties = {
  background: "rgba(255, 255, 255, 0.075)",
  border: "1.5px solid rgba(255, 255, 255, 0.16)",
  borderRadius: 40,
  boxShadow: "inset 0 1.5px 0 rgba(255, 255, 255, 0.12)",
};

const tileTitle: CSSProperties = {
  fontSize: 32,
  fontWeight: 600,
  color: INK_SOFT,
  margin: 0,
};

function Heatmap({ year }: { year: YearHeatmap }) {
  const leading = year.days[0]?.weekday ?? 0;
  return (
    <section style={{ ...glass, padding: "28px 32px 32px" }}>
      <div style={{ display: "flex", justifyContent: "space-between" }}>
        <p style={tileTitle}>השנה הכי עמוסה: {year.year}</p>
        <p style={tileTitle}>{formatNumber(year.total)} הודעות</p>
      </div>
      <div
        style={{
          display: "grid",
          gridAutoFlow: "column",
          gridTemplateRows: "repeat(7, 13px)",
          gridAutoColumns: 13,
          gap: 3,
          justifyContent: "center",
          marginTop: 22,
        }}
      >
        {Array.from({ length: leading }, (_, i) => (
          <span key={`pad-${i}`} />
        ))}
        {year.days.map((d) => (
          <span
            key={d.date}
            style={{
              borderRadius: 3,
              background: HEAT[heatLevel(d.count, year.max)],
            }}
          />
        ))}
      </div>
    </section>
  );
}

function TalkDonut({ stats }: { stats: AnalysisResult["stats"] }) {
  const total = stats.summary.totalMessages;
  const slices = stats.users.slice(0, MAX_SLICES).map((u, i) => ({
    name: u.name,
    count: u.messageCount,
    pct: u.percentage,
    color: SERIES_HEX[i % SERIES_HEX.length],
  }));
  const others = stats.users.slice(MAX_SLICES);
  if (others.length) {
    const count = others.reduce((sum, u) => sum + u.messageCount, 0);
    slices.push({
      name: `עוד ${others.length}`,
      count,
      pct: safePct(count, total),
      color: OTHER_HEX,
    });
  }

  const radius = 72;
  const circumference = 2 * Math.PI * radius;
  // Each slice's arc length and where it starts, computed up front so the
  // render stays pure (no mutation inside the JSX map).
  const arcs = slices.reduce<Array<{ length: number; start: number }>>(
    (acc, s) => {
      const prev = acc[acc.length - 1];
      const start = prev ? prev.start + prev.length : 0;
      const length = total ? (s.count / total) * circumference : 0;
      return [...acc, { length, start }];
    },
    [],
  );

  return (
    <section
      style={{
        ...glass,
        flex: 1.75,
        minWidth: 0,
        padding: "28px 32px",
        display: "flex",
        flexDirection: "column",
      }}
    >
      <p style={tileTitle}>מי מדבר הכי הרבה</p>
      <div
        style={{
          flex: 1,
          display: "flex",
          alignItems: "center",
          gap: 32,
          minHeight: 0,
        }}
      >
        <svg
          width={210}
          height={210}
          viewBox="0 0 180 180"
          style={{ flexShrink: 0 }}
        >
          <g transform="rotate(-90 90 90)">
            {slices.map((s, i) => {
              const { length, start } = arcs[i];
              const dash = Math.max(0, length - (slices.length > 1 ? 2.5 : 0));
              return (
                <circle
                  key={s.name}
                  cx={90}
                  cy={90}
                  r={radius}
                  fill="none"
                  stroke={s.color}
                  strokeWidth={28}
                  strokeDasharray={`${dash} ${circumference - dash}`}
                  strokeDashoffset={-start}
                />
              );
            })}
          </g>
        </svg>
        <ul
          style={{
            flex: 1,
            minWidth: 0,
            margin: 0,
            padding: 0,
            listStyle: "none",
            fontSize: 28,
            lineHeight: "38px",
          }}
        >
          {slices.map((s) => (
            <li
              key={s.name}
              style={{ display: "flex", alignItems: "center", gap: 12 }}
            >
              <span
                style={{
                  width: 18,
                  height: 18,
                  flexShrink: 0,
                  borderRadius: 9,
                  background: s.color,
                }}
              />
              <bdi
                style={{
                  flex: 1,
                  minWidth: 0,
                  overflow: "hidden",
                  whiteSpace: "nowrap",
                  textOverflow: "ellipsis",
                }}
              >
                {s.name}
              </bdi>
              <span dir="ltr" style={{ fontWeight: 700 }}>
                {Math.round(s.pct)}%
              </span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

function TopEmojis({ emojis }: { emojis: AnalysisResult["stats"]["topEmojis"] }) {
  const top = emojis.slice(0, 3);
  return (
    <section
      style={{
        ...glass,
        flex: 1,
        minWidth: 0,
        padding: "28px 32px",
        display: "flex",
        flexDirection: "column",
      }}
    >
      <p style={tileTitle}>טופ אימוג׳י</p>
      {top.length === 0 ? (
        <p style={{ margin: "auto 0", fontSize: 36, color: INK_SOFT }}>
          אפס. מרשים, או מדאיג.
        </p>
      ) : (
        <ol
          style={{
            flex: 1,
            margin: 0,
            padding: 0,
            listStyle: "none",
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-evenly",
          }}
        >
          {top.map((e) => (
            <li
              key={e.value}
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
              }}
            >
              <span style={{ fontSize: 64, lineHeight: "76px" }}>{e.value}</span>
              <span style={{ fontSize: 34, fontWeight: 700 }}>
                {formatNumber(e.count)}
              </span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function titleFor(result: AnalysisResult, report: AIReport): string {
  if (!result.groupName) return report.headline;
  return result.category === "couple"
    ? `הדוח של ${result.groupName}`
    : `הדוח של קבוצת ${result.groupName}`;
}

/** Long text gets smaller type, so a short roast fills the tile too. */
function sizeFor(length: number, tiers: Array<[number, number]>, min: number) {
  return tiers.find(([limit]) => length <= limit)?.[1] ?? min;
}

/**
 * The 9:16 story image. Fixed pixel sizes on purpose: it's captured at exactly
 * 1080×1920 and never shown responsively. The top padding keeps the title
 * clear of the profile bar Instagram draws over a story.
 */
export default function ShareableExportCard({
  ref,
  result,
  report,
}: {
  ref?: Ref<HTMLDivElement>;
  result: AnalysisResult;
  report: AIReport;
}) {
  const { stats } = result;
  const title = titleFor(result, report);
  // The tagline is written to stand alone; the intro is too long for a tile.
  const roast = report.tagline || report.verdict.text;
  const roastSize = sizeFor(
    roast.length,
    [
      [160, 66],
      [260, 56],
      [380, 48],
      [500, 42],
    ],
    36,
  );
  const busiestYear = stats.heatmap.reduce<YearHeatmap | null>(
    (best, y) => (!best || y.total > best.total ? y : best),
    null,
  );

  return (
    <div
      ref={ref}
      dir="rtl"
      lang="he"
      style={{
        position: "relative",
        width: EXPORT_WIDTH,
        height: EXPORT_HEIGHT,
        boxSizing: "border-box",
        overflow: "hidden",
        padding: "150px 56px 56px",
        display: "flex",
        flexDirection: "column",
        gap: 24,
        direction: "rtl",
        textAlign: "right",
        color: INK,
        fontFamily: "var(--font-plex), system-ui, sans-serif",
        background: [
          "radial-gradient(760px 620px at 88% 12%, rgba(226, 51, 150, 0.42), transparent 70%)",
          "radial-gradient(820px 720px at 8% 58%, rgba(92, 72, 255, 0.45), transparent 70%)",
          "radial-gradient(700px 560px at 80% 96%, rgba(0, 170, 220, 0.26), transparent 70%)",
          "linear-gradient(165deg, #0a0620 0%, #170a3a 48%, #070b24 100%)",
        ].join(", "),
      }}
    >
      <header>
        <p style={{ margin: 0, fontSize: 34, fontWeight: 600, color: INK_SOFT }}>
          {CATEGORY_LABELS[result.category]} ·{" "}
          {formatNumber(stats.summary.totalMessages)} הודעות
        </p>
        <h1
          style={{
            margin: "8px 0 0",
            fontFamily: "var(--font-frank), serif",
            fontSize: sizeFor(
              title.length,
              [
                [18, 92],
                [30, 76],
              ],
              62,
            ),
            fontWeight: 900,
            lineHeight: 1.08,
            display: "-webkit-box",
            WebkitBoxOrient: "vertical",
            WebkitLineClamp: 2,
            overflow: "hidden",
          }}
        >
          <bdi>{title}</bdi>
        </h1>
      </header>

      <section
        style={{
          ...glass,
          flex: 1,
          minHeight: 0,
          padding: "40px 48px",
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          background:
            "linear-gradient(150deg, rgba(255, 255, 255, 0.14), rgba(255, 255, 255, 0.05))",
        }}
      >
        <p style={{ margin: 0, fontSize: 32, fontWeight: 600, color: "#f3a6ff" }}>
          {CRITIC_NAME} אומר:
        </p>
        <p
          dir="rtl"
          style={{
            margin: "20px 0 0",
            fontFamily: "var(--font-frank), serif",
            fontSize: roastSize,
            fontWeight: 500,
            lineHeight: ROAST_LINE_HEIGHT,
            textAlign: "right",
            unicodeBidi: "plaintext",
            display: "-webkit-box",
            WebkitBoxOrient: "vertical",
            WebkitLineClamp: Math.floor(
              ROAST_MAX_HEIGHT / (roastSize * ROAST_LINE_HEIGHT),
            ),
            overflow: "hidden",
          }}
        >
          {roast}
        </p>
      </section>

      {busiestYear && <Heatmap year={busiestYear} />}

      <div style={{ display: "flex", gap: 24, height: 340 }}>
        <TalkDonut stats={stats} />
        <TopEmojis emojis={stats.topEmojis} />
      </div>

      <p
        style={{
          margin: 0,
          textAlign: "center",
          fontSize: 28,
          color: "rgba(245, 242, 255, 0.45)",
        }}
      >
        מה {CRITIC_NAME} חושב על הצ׳אט שלכם?
      </p>
    </div>
  );
}
