"use client";

import { useEffect, useRef, useState } from "react";
import type { ChatStats, UserStats, YearHeatmap } from "@/lib/whatsappParser";
import {
  formatClock,
  formatDate,
  formatDays,
  formatHour,
  formatMinutes,
  formatMonth,
  formatNumber,
  formatShortDate,
} from "@/lib/format";
import { CONVERSATION_GAP_MIN, safePct } from "@/lib/whatsappParser";
import { OTHER_HEX, SERIES_HEX } from "@/lib/storyCanvas";
import Panel from "./Panel";
import StoryButton from "./StoryButton";

// Color follows the person (ordered by message count), never their rank in a chart.
const SERIES = [
  "var(--color-series-1)",
  "var(--color-series-2)",
  "var(--color-series-3)",
  "var(--color-series-4)",
  "var(--color-series-5)",
  "var(--color-series-6)",
];
const OTHER = "var(--color-series-other)";
const MAX_SLICES = SERIES.length;

export function userColor(users: UserStats[], name: string): string {
  const i = users.findIndex((u) => u.name === name);
  return i >= 0 && i < MAX_SLICES ? SERIES[i] : OTHER;
}

const WEEKDAYS = ["ראשון", "שני", "שלישי", "רביעי", "חמישי", "שישי", "שבת"];

// ---------------------------------------------------------------------------
// Calendar heatmap
// ---------------------------------------------------------------------------

const HEAT = [
  "var(--color-heat-0)",
  "var(--color-heat-1)",
  "var(--color-heat-2)",
  "var(--color-heat-3)",
  "var(--color-heat-4)",
];

export function heatLevel(count: number, max: number) {
  if (!count || !max) return 0;
  const r = count / max;
  return r <= 0.25 ? 1 : r <= 0.5 ? 2 : r <= 0.75 ? 3 : 4;
}

function YearGrid({ year }: { year: YearHeatmap }) {
  const [hover, setHover] = useState<{
    date: string;
    count: number;
    weekday: number;
  } | null>(null);
  const leading = year.days[0]?.weekday ?? 0;
  const columns = Math.ceil((leading + year.days.length) / 7);
  const template = { gridTemplateColumns: `repeat(${columns}, 12px)` };

  const months = year.days
    .map((d, i) => ({ d, i }))
    .filter(({ d }) => d.date.endsWith("-01"))
    .map(({ d, i }) => ({
      label: formatMonth(d.date),
      column: Math.floor((leading + i) / 7) + 1,
    }));

  return (
    <div>
      <p className="mb-4 min-h-6 text-ink-soft" aria-live="polite">
        {hover ? (
          <>
            <span className="font-semibold text-ink">
              {formatNumber(hover.count)} הודעות
            </span>{" "}
            ביום {WEEKDAYS[hover.weekday]}, {formatDate(hover.date)}
          </>
        ) : (
          <>רחפו על יום כדי לראות כמה הודעות נשלחו בו.</>
        )}
      </p>
      <div className="overflow-x-auto pb-2">
        <div className="w-max">
          <div
            className="grid gap-[3px] text-xs text-ink-faint"
            style={template}
            aria-hidden
          >
            {months.map((m) => (
              <span
                key={m.label}
                style={{ gridColumnStart: m.column }}
                className="whitespace-nowrap"
              >
                {m.label}
              </span>
            ))}
          </div>
          <div
            className="mt-1.5 grid grid-flow-col grid-rows-7 gap-[3px]"
            style={template}
            role="img"
            aria-label={`לוח פעילות לשנת ${year.year}: ${formatNumber(year.total)} הודעות, עד ${formatNumber(year.max)} ביום`}
            onMouseLeave={() => setHover(null)}
          >
            {Array.from({ length: leading }, (_, i) => (
              <span key={`pad-${i}`} />
            ))}
            {year.days.map((d) => (
              <span
                key={d.date}
                onMouseEnter={() => setHover(d)}
                className="size-3 rounded-[3px] outline-ink hover:outline-2"
                style={{ background: HEAT[heatLevel(d.count, year.max)] }}
              />
            ))}
          </div>
        </div>
      </div>
      <div
        className="mt-3 flex items-center gap-1.5 text-xs text-ink-faint"
        aria-hidden
      >
        <span className="me-1">פחות</span>
        {HEAT.map((c) => (
          <span
            key={c}
            className="size-3 rounded-[3px]"
            style={{ background: c }}
          />
        ))}
        <span className="ms-1">יותר</span>
      </div>
    </div>
  );
}

/**
 * Year selector that doubles as a decade overview: one column per year, its
 * bar sized by that year's total. Scrolls sideways on narrow screens, so 10+
 * years stay compact; only the selected year's grid is rendered.
 */
function YearStrip({
  heatmap,
  selected,
  onSelect,
}: {
  heatmap: YearHeatmap[];
  selected: number;
  onSelect: (i: number) => void;
}) {
  const max = Math.max(1, ...heatmap.map((y) => y.total));
  const scrollerRef = useRef<HTMLDivElement>(null);

  // Keep the selected year visible (the strip starts at the oldest year in
  // RTL, but the newest is selected). Horizontal only — never jumps the page.
  useEffect(() => {
    const scroller = scrollerRef.current;
    const active = scroller?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!scroller || !active) return;
    const s = scroller.getBoundingClientRect();
    const a = active.getBoundingClientRect();
    scroller.scrollBy({ left: a.left - s.left - (s.width - a.width) / 2 });
  }, [selected]);

  return (
    <div ref={scrollerRef} className="-mx-1 mb-5 overflow-x-auto px-1 pb-1">
      <div
        className="flex min-w-full items-end gap-1.5"
        role="tablist"
        aria-label="בחירת שנה"
      >
        {heatmap.map((y, i) => {
          const active = i === selected;
          return (
            <button
              key={y.year}
              type="button"
              role="tab"
              aria-selected={active}
              aria-label={`${y.year}: ${formatNumber(y.total)} הודעות`}
              onClick={() => onSelect(i)}
              className={`group flex min-w-12 flex-1 flex-col items-center gap-1.5 rounded-xl px-1 pb-1.5 pt-2 transition-colors ${
                active ? "bg-ink text-paper" : "hover:bg-paper"
              }`}
            >
              <span className="flex h-14 w-full items-end justify-center">
                <span
                  className={`w-3/5 max-w-6 rounded-t-[4px] ${
                    active ? "bg-marker" : "bg-heat-3 group-hover:bg-heat-4"
                  }`}
                  style={{ height: `${Math.max(4, (y.total / max) * 100)}%` }}
                />
              </span>
              <span className="text-xs font-semibold tabular-nums">{y.year}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function CalendarHeatmap({ heatmap }: { heatmap: YearHeatmap[] }) {
  const [selected, setSelected] = useState(heatmap.length - 1);
  const year = heatmap[selected];
  if (!year) return null;

  return (
    <Panel
      title="לוח הפעילות"
      note={`${formatNumber(year.total)} הודעות ב-${year.year}. כל ריבוע הוא יום, וככל שהוא כהה יותר, דיברתם יותר.`}
    >
      {heatmap.length > 1 && (
        <YearStrip heatmap={heatmap} selected={selected} onSelect={setSelected} />
      )}
      <YearGrid key={year.year} year={year} />
    </Panel>
  );
}

// ---------------------------------------------------------------------------
// Who talks — donut + legend
// ---------------------------------------------------------------------------

export function TalkShare({
  users,
  total,
}: {
  users: UserStats[];
  total: number;
}) {
  const [active, setActive] = useState<string | null>(null);

  const slices = users.slice(0, MAX_SLICES).map((u) => ({
    name: u.name,
    count: u.messageCount,
    pct: u.percentage,
    color: userColor(users, u.name),
  }));
  const rest = users.slice(MAX_SLICES);
  if (rest.length) {
    const count = rest.reduce((s, u) => s + u.messageCount, 0);
    slices.push({
      name: `אחרים (${rest.length})`,
      count,
      pct: safePct(count, total),
      color: OTHER,
    });
  }

  const r = 70;
  const C = 2 * Math.PI * r;
  const gap = slices.length > 1 ? 2.5 : 0;
  const lengths = slices.map((s) => (total ? (s.count / total) * C : 0));
  const offsets = lengths.map((_, i) =>
    lengths.slice(0, i).reduce((a, b) => a + b, 0),
  );
  const focus = slices.find((s) => s.name === active);

  return (
    <Panel
      title="מי מדבר"
      note="החלק של כל אחד מכלל ההודעות."
      action={
        <StoryButton
          filename="who-talks"
          card={() => ({
            kind: "talk",
            total,
            rows: slices.map((s, i) => ({
              name: s.name,
              pct: s.pct,
              color: i < MAX_SLICES ? SERIES_HEX[i] : OTHER_HEX,
            })),
          })}
        />
      }
    >
      <div className="flex flex-col items-center gap-8 sm:flex-row sm:items-center">
        <div className="relative size-48 shrink-0">
          <svg
            viewBox="0 0 180 180"
            className="size-full -rotate-90"
            aria-hidden
          >
            {slices.map((s, i) => {
              const dash = Math.max(0, lengths[i] - gap);
              return (
                <circle
                  key={s.name}
                  cx="90"
                  cy="90"
                  r={r}
                  fill="none"
                  stroke={s.color}
                  strokeWidth={active && active !== s.name ? 20 : 26}
                  strokeDasharray={`${dash} ${C - dash}`}
                  strokeDashoffset={-offsets[i]}
                  opacity={active && active !== s.name ? 0.35 : 1}
                  onMouseEnter={() => setActive(s.name)}
                  onMouseLeave={() => setActive(null)}
                  className="cursor-default transition-[opacity,stroke-width] duration-150"
                />
              );
            })}
          </svg>
          <div className="pointer-events-none absolute inset-0 grid place-items-center text-center">
            <div>
              <p className="font-display text-3xl font-bold">
                {focus ? `${focus.pct}%` : formatNumber(total)}
              </p>
              <p className="max-w-24 truncate text-sm text-ink-soft">
                {focus ? <bdi>{focus.name}</bdi> : "הודעות"}
              </p>
            </div>
          </div>
        </div>

        <ul className="w-full space-y-1">
          {slices.map((s) => (
            <li
              key={s.name}
              onMouseEnter={() => setActive(s.name)}
              onMouseLeave={() => setActive(null)}
              className={`flex items-center gap-3 rounded-xl px-3 py-2 transition-colors ${active === s.name ? "bg-paper" : ""}`}
            >
              <span
                className="size-3 shrink-0 rounded-full"
                style={{ background: s.color }}
                aria-hidden
              />
              <bdi className="min-w-0 flex-1 truncate font-medium">
                {s.name}
              </bdi>
              <span className="font-semibold tabular-nums">{s.pct}%</span>
              <span className="w-16 text-end text-sm tabular-nums text-ink-faint">
                {formatNumber(s.count)}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </Panel>
  );
}

// ---------------------------------------------------------------------------
// Who opens — progress bars
// ---------------------------------------------------------------------------

export function Openers({
  users,
  totalConversations,
}: {
  users: UserStats[];
  totalConversations: number;
}) {
  const rows = [...users]
    .sort((a, b) => b.conversationsStarted - a.conversationsStarted)
    .slice(0, 8);
  const max = Math.max(1, ...rows.map((u) => u.conversationsStartedPercentage));

  return (
    <Panel
      title="מי פותח את השיחה"
      note={`מתוך ${formatNumber(totalConversations)} שיחות. שיחה חדשה מתחילה אחרי ${CONVERSATION_GAP_MIN / 60} שעות של שקט.`}
    >
      <ul className="space-y-5">
        {rows.map((u, i) => (
          <li key={u.name}>
            <div className="mb-2 flex items-baseline gap-2">
              <span className="min-w-0 flex-1 truncate font-medium">
                <bdi>{u.name}</bdi>
                {i === 0 && u.conversationsStarted > 0 && (
                  <span className="ms-2 text-sm text-roast-deep">
                    פותח/ת הכי הרבה
                  </span>
                )}
              </span>
              <span className="font-semibold tabular-nums">
                {u.conversationsStartedPercentage}%
              </span>
              <span className="text-sm tabular-nums text-ink-faint">
                {formatNumber(u.conversationsStarted)}
              </span>
            </div>
            <div className="h-2.5 rounded-full bg-heat-0">
              <div
                className="h-full rounded-full"
                style={{
                  width: `${(u.conversationsStartedPercentage / max) * 100}%`,
                  background: userColor(users, u.name),
                }}
              />
            </div>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

// ---------------------------------------------------------------------------
// Response times — medals
// ---------------------------------------------------------------------------

const MEDALS = ["🥇", "🥈", "🥉"];

export function ResponseTimes({ users }: { users: UserStats[] }) {
  // Median, not average: one overnight reply would wreck an average.
  const ranked = users
    .filter((u) => u.medianResponseMinutes !== null)
    .sort((a, b) => a.medianResponseMinutes! - b.medianResponseMinutes!)
    .slice(0, 10);

  return (
    <Panel
      title="זמני תגובה"
      note={`כמה זמן לוקח לכל אחד לענות להודעה של מישהו אחר (חציון, תגובות עד ${CONVERSATION_GAP_MIN / 60} שעות).`}
    >
      {ranked.length === 0 ? (
        <p className="text-ink-soft">אין מספיק התכתבות הלוך-חזור כדי למדוד.</p>
      ) : (
        <ol className="divide-y divide-line">
          {ranked.map((u, i) => (
            <li
              key={u.name}
              className="flex items-center gap-4 py-3.5 first:pt-0 last:pb-0"
            >
              <span
                className="grid w-9 shrink-0 place-items-center text-2xl"
                aria-label={`מקום ${i + 1}`}
              >
                {MEDALS[i] ?? (
                  <span className="text-base font-semibold text-ink-faint">
                    {i + 1}
                  </span>
                )}
              </span>
              <bdi className="min-w-0 flex-1 truncate font-medium">
                {u.name}
              </bdi>
              <span className="text-end">
                <span className="block font-display text-xl font-bold tabular-nums">
                  {formatMinutes(u.medianResponseMinutes!)}
                </span>
                <span className="block text-xs text-ink-faint">
                  מתוך {formatNumber(u.responseSamples)} תגובות
                </span>
              </span>
            </li>
          ))}
        </ol>
      )}
    </Panel>
  );
}

// ---------------------------------------------------------------------------
// Peak day, longest silence, hours
// ---------------------------------------------------------------------------

const MOMENT_LABELS = {
  burst: { title: "פרץ הודעות", icon: "🔥" },
  late_night: { title: "שיחת לילה", icon: "🌙" },
} as const;

function HotMoments({ moments }: { moments: ChatStats["moments"] }) {
  if (!moments?.length) return null;
  return (
    <section className="col-span-full rounded-[24px] border border-line bg-card p-6 sm:p-7">
      <h3 className="font-display text-2xl font-bold">רגעי שיא</h3>
      <p className="mt-1 text-ink-soft">
        פרצים של 20+ הודעות בתוך 5 דקות, ושיחות שהתנהלו בין חצות ל-5 בבוקר.
      </p>
      <ul className="mt-5 grid gap-3 sm:grid-cols-2">
        {moments.map((m) => {
          const minutes = Math.max(
            1,
            Math.round((m.endTs - m.startTs) / 60_000),
          );
          return (
            <li
              key={`${m.kind}-${m.startTs}`}
              className="flex gap-3 rounded-2xl bg-paper p-4"
            >
              <span className="text-2xl leading-none" aria-hidden>
                {MOMENT_LABELS[m.kind].icon}
              </span>
              <div className="min-w-0">
                <p className="font-semibold">
                  {MOMENT_LABELS[m.kind].title} · {formatShortDate(m.date)},{" "}
                  <span dir="ltr">{formatClock(m.startTs)}</span>
                </p>
                <p className="text-sm text-ink-soft">
                  {formatNumber(m.count)} הודעות ב-{formatNumber(minutes)} דק׳ ·{" "}
                  {m.participants.slice(0, 3).map((name, i) => (
                    <span key={name}>
                      {i > 0 && ", "}
                      <bdi>{name}</bdi>
                    </span>
                  ))}
                  {m.participants.length > 3 &&
                    ` ועוד ${m.participants.length - 3}`}
                </p>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function Moments({ stats }: { stats: ChatStats }) {
  const { peakDay, longestSilence, streak } = stats;
  return (
    <div className={`grid gap-4 sm:grid-cols-2 ${streak && streak.days > 1 ? "lg:grid-cols-3" : ""}`}>
      {peakDay && (
        <section className="rounded-[24px] bg-bubble p-6 sm:p-7">
          <h3 className="font-medium text-ink-soft">יום השיא</h3>
          <p className="mt-3 font-display text-6xl font-black leading-none tabular-nums">
            {formatNumber(peakDay.count)}
          </p>
          <p className="mt-2 text-lg">הודעות ב-{formatDate(peakDay.date)}</p>
        </section>
      )}
      {longestSilence && (
        <section className="rounded-[24px] border border-dashed border-ink/30 p-6 sm:p-7">
          <h3 className="font-medium text-ink-soft">השתיקה הארוכה ביותר</h3>
          <p className="mt-3 font-display text-6xl font-black leading-none">
            {formatDays(longestSilence.days)}
          </p>
          <p className="mt-2 text-lg">
            מ-{formatShortDate(longestSilence.from.slice(0, 10))} עד{" "}
            {formatShortDate(longestSilence.to.slice(0, 10))}
          </p>
        </section>
      )}
      {streak && streak.days > 1 && (
        <section className="rounded-[24px] bg-marker/40 p-6 sm:p-7">
          <h3 className="font-medium text-ink-soft">הרצף הארוך ביותר</h3>
          <p className="mt-3 font-display text-6xl font-black leading-none tabular-nums">
            {formatNumber(streak.days)}
          </p>
          <p className="mt-2 text-lg">
            ימים ברצף, מ-{formatShortDate(streak.from)} עד {formatDate(streak.to)}
          </p>
        </section>
      )}
      <HotMoments moments={stats.moments} />
    </div>
  );
}

export function HourlyChart({ histogram }: { histogram: number[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(1, ...histogram);
  const peak = histogram.indexOf(max);
  const total = histogram.reduce((s, v) => s + v, 0);
  const shown = hover ?? peak;

  return (
    <Panel
      title="שעות הפעילות"
      note="כמה הודעות נשלחו בכל שעה ביום, על פני כל הצ׳אט."
    >
      <p className="mb-4 text-ink-soft" aria-live="polite">
        {hover === null && "השעה הכי עמוסה: "}
        <span className="font-semibold text-ink">
          {formatHour(shown)}
        </span>, {formatNumber(histogram[shown])} הודעות (
        {total ? Math.round((histogram[shown] / total) * 100) : 0}%)
      </p>
      <div
        className="flex h-40 items-end gap-[3px]"
        role="img"
        aria-label={`השעה הפעילה ביותר: ${formatHour(peak)}`}
        onMouseLeave={() => setHover(null)}
      >
        {histogram.map((count, hour) => (
          <div
            key={hour}
            className="flex h-full flex-1 items-end"
            onMouseEnter={() => setHover(hour)}
          >
            <div
              className="w-full rounded-t-[4px] transition-opacity"
              style={{
                height: `${Math.max(2, (count / max) * 100)}%`,
                background:
                  hour === peak ? "var(--color-roast)" : "var(--color-heat-3)",
                opacity: hover !== null && hover !== hour ? 0.45 : 1,
              }}
            />
          </div>
        ))}
      </div>
      <div
        className="mt-2 flex justify-between text-xs text-ink-faint"
        aria-hidden
      >
        <span>00:00</span>
        <span>06:00</span>
        <span>12:00</span>
        <span>18:00</span>
        <span>23:00</span>
      </div>
    </Panel>
  );
}

// ---------------------------------------------------------------------------
// Words & emojis
// ---------------------------------------------------------------------------

export function Words({ words }: { words: ChatStats["topWords"] }) {
  const top = words.slice(0, 12);
  const max = Math.max(1, ...top.map((w) => w.count));
  return (
    <Panel title="המילים שלכם" note="המילים הכי נפוצות, בלי מילות קישור.">
      {top.length === 0 ? (
        <p className="text-ink-soft">לא נמצאו מספיק מילים.</p>
      ) : (
        <ol className="space-y-2.5">
          {top.map((w, i) => (
            <li key={w.value} className="flex items-center gap-3">
              <span className="w-5 text-sm tabular-nums text-ink-faint">
                {i + 1}
              </span>
              <span className="relative min-w-0 flex-1">
                <span
                  className="absolute inset-y-0 start-0 rounded-md bg-heat-1"
                  style={{ width: `${(w.count / max) * 100}%` }}
                  aria-hidden
                />
                <span
                  className="relative block truncate px-2.5 py-1 font-medium"
                  dir="auto"
                >
                  {w.value}
                </span>
              </span>
              <span className="w-12 text-end text-sm font-semibold tabular-nums">
                {formatNumber(w.count)}
              </span>
            </li>
          ))}
        </ol>
      )}
    </Panel>
  );
}

export function Emojis({ emojis }: { emojis: ChatStats["topEmojis"] }) {
  const top = emojis.slice(0, 12);
  return (
    <Panel title="האימוג׳ים" note="מה אתם שולחים כשנגמרות לכם המילים.">
      {top.length === 0 ? (
        <p className="text-ink-soft">אף אימוג׳י. מרשים, או מדאיג.</p>
      ) : (
        <ol className="grid grid-cols-3 gap-2.5 sm:grid-cols-4">
          {top.map((e, i) => (
            <li
              key={e.value}
              className={`flex flex-col items-center rounded-2xl py-4 ${i === 0 ? "col-span-1 bg-marker/60" : "bg-paper"}`}
            >
              <span className="text-4xl leading-none" aria-hidden>
                {e.value}
              </span>
              <span className="sr-only">{e.value}</span>
              <span className="mt-2 text-sm font-semibold tabular-nums">
                {formatNumber(e.count)}
              </span>
            </li>
          ))}
        </ol>
      )}
    </Panel>
  );
}
