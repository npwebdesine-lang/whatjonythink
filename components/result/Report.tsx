"use client";

import { useState } from "react";
import { ChevronDown, LockKeyhole } from "lucide-react";
import type { AIReport, ReportParticipant } from "@/lib/openaiAnalyzer";
import type { UserStats } from "@/lib/whatsappParser";
import { readRevealed, saveRevealed } from "@/lib/resultStore";
import { CRITIC_NAME } from "@/lib/shareText";
import { userColor } from "./Charts";
import StoryButton from "./StoryButton";

function Paragraphs({
  text,
  className = "",
}: {
  text: string;
  className?: string;
}) {
  return (
    <>
      {text
        .split(/\n{2,}/)
        .filter(Boolean)
        .map((p, i) => (
          <p key={i} className={className}>
            {p}
          </p>
        ))}
    </>
  );
}

/** Opened cards/sections, persisted for the tab so a refresh keeps them open. */
function useRevealed() {
  // The result page only renders after hydration, so sessionStorage is safe here.
  const [revealed, setRevealed] = useState(readRevealed);
  const reveal = (...ids: string[]) =>
    setRevealed((prev) => {
      const next = new Set(prev);
      ids.forEach((id) => next.add(id));
      saveRevealed(next);
      return next;
    });
  const toggle = (id: string) =>
    setRevealed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      saveRevealed(next);
      return next;
    });
  return { revealed, reveal, toggle };
}

// ---------------------------------------------------------------------------
// Participants — sealed dossiers
// ---------------------------------------------------------------------------

function Dossier({
  p,
  stats,
  users,
  open,
  onOpen,
}: {
  p: ReportParticipant;
  stats: UserStats | undefined;
  users: UserStats[];
  open: boolean;
  onOpen: () => void;
}) {
  const statLine = stats ? `${stats.percentage}% מההודעות` : null;

  return (
    <article className="relative flex flex-col overflow-hidden rounded-[24px] border border-line bg-card p-6 sm:p-7">
      <div className="flex items-center gap-3">
        <span
          className={`grid size-14 shrink-0 place-items-center rounded-full bg-paper text-3xl transition-[filter] duration-500 ${open ? "" : "blur-[6px]"}`}
          aria-hidden
        >
          {p.emoji}
        </span>
        <div className="min-w-0">
          <p className="flex items-center gap-2 font-medium text-ink-soft">
            <span
              className="size-2.5 shrink-0 rounded-full"
              style={{ background: userColor(users, p.name) }}
              aria-hidden
            />
            <bdi className="truncate">{p.name}</bdi>
          </p>
          {statLine && <p className="text-sm text-ink-faint">{statLine}</p>}
        </div>
        {open && (
          <span
            className="stamp ms-auto shrink-0 rounded-md border-2 border-roast px-2 py-0.5 text-xs font-bold text-roast"
            aria-hidden
          >
            נחשף
          </span>
        )}
      </div>

      <div
        className={
          open ? "unseal" : "pointer-events-none select-none blur-[10px]"
        }
        aria-hidden={!open}
      >
        <h3 className="mt-5 font-display text-[1.75rem] font-bold leading-tight">
          {p.title}
        </h3>
        <p className="mt-3 leading-relaxed text-ink-soft">{p.description}</p>
        {p.signatureQuote && (
          <blockquote className="bubble-in mt-5 w-fit max-w-full self-start rounded-2xl bg-bubble px-4 py-2.5">
            <p className="leading-relaxed" dir="auto">
              ״{p.signatureQuote}״
            </p>
          </blockquote>
        )}
      </div>

      {open ? (
        <div className="mt-5 flex">
          <StoryButton
            filename={`roast-${p.name}`}
            card={() => ({
              kind: "participant",
              name: p.name,
              emoji: p.emoji,
              title: p.title,
              description: p.description,
              quote: p.signatureQuote,
              stat: statLine,
            })}
          />
        </div>
      ) : (
        <button
          type="button"
          onClick={onOpen}
          className="group absolute inset-x-0 bottom-0 top-24 flex flex-col items-center justify-center gap-2 bg-gradient-to-b from-card/40 to-card/90 text-center"
        >
          <span className="grid size-14 place-items-center rounded-full bg-ink text-paper transition-transform group-hover:scale-110 group-focus-visible:scale-110">
            <LockKeyhole className="size-6" aria-hidden />
          </span>
          <span className="font-display text-xl font-bold">תיק סודי</span>
          <span className="text-sm text-ink-soft">
            לחצו כדי לפתוח את התיק של <bdi>{p.name}</bdi>
          </span>
        </button>
      )}
    </article>
  );
}

export function Participants({
  report,
  users,
}: {
  report: AIReport;
  users: UserStats[];
}) {
  const { revealed, reveal } = useRevealed();
  const ids = report.participants.map((p) => `p:${p.name}`);
  const sealed = ids.filter((id) => !revealed.has(id)).length;

  return (
    <section>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="font-display text-4xl font-bold sm:text-5xl">
            המשתתפים
          </h2>
          <p className="mt-2 text-lg text-ink-soft">
            לכל אחד יש תיק. ערעורים לא יתקבלו.
          </p>
        </div>
        {sealed > 1 && (
          <button
            type="button"
            onClick={() => reveal(...ids)}
            className="rounded-full border border-ink/20 px-4 py-2 text-sm font-semibold transition-colors hover:border-ink"
          >
            פתחו את כל {sealed} התיקים
          </button>
        )}
      </div>
      <div className="mt-8 grid gap-4 md:grid-cols-2">
        {report.participants.map((p) => (
          <Dossier
            key={p.name}
            p={p}
            users={users}
            stats={users.find((u) => u.name === p.name)}
            open={revealed.has(`p:${p.name}`)}
            onOpen={() => reveal(`p:${p.name}`)}
          />
        ))}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Awards — Oscars / Hall of Shame
// ---------------------------------------------------------------------------

export function Awards({
  report,
  users,
}: {
  report: AIReport;
  users: UserStats[];
}) {
  // Reports cached before awards existed have no field at all.
  const awards = report.awards ?? [];
  if (awards.length === 0) return null;

  return (
    <section aria-labelledby="awards-title">
      <h2
        id="awards-title"
        className="font-display text-4xl font-bold sm:text-5xl"
      >
        טקס הפרסים
      </h2>
      <p className="mt-2 text-lg text-ink-soft">
        הזוכים נבחרו לפי המספרים. אין ועדת ערר.
      </p>
      <ol className="mt-8 grid gap-4 md:grid-cols-2">
        {awards.map((a, i) => (
          <li
            key={i}
            className="flex flex-col rounded-[24px] border border-line bg-card p-6 sm:p-7"
          >
            <div className="flex items-center gap-3">
              <span
                className="grid size-14 shrink-0 place-items-center rounded-full bg-paper text-3xl"
                aria-hidden
              >
                {a.emoji}
              </span>
              <h3 className="font-display text-2xl font-bold leading-tight">
                {a.title}
              </h3>
            </div>
            <p className="mt-5 flex items-center gap-2 text-sm font-semibold">
              <span className="text-ink-faint">הזוכה:</span>
              <span
                className="size-2.5 shrink-0 rounded-full"
                style={{ background: userColor(users, a.winner) }}
                aria-hidden
              />
              <bdi>{a.winner}</bdi>
            </p>
            <p className="mt-2 leading-relaxed text-ink-soft">{a.reason}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Glossary — inside-joke dictionary
// ---------------------------------------------------------------------------

export function Glossary({ report }: { report: AIReport }) {
  const glossary = report.glossary ?? [];
  if (glossary.length === 0) return null;

  return (
    <section aria-labelledby="glossary-title">
      <h2
        id="glossary-title"
        className="font-display text-4xl font-bold sm:text-5xl"
      >
        המילון הפנימי
      </h2>
      <p className="mt-2 text-lg text-ink-soft">
        למי שהצטרף לקבוצה אתמול ולא מבין כלום.
      </p>
      <dl className="mt-8 divide-y divide-line rounded-[24px] border border-line bg-card px-6 sm:px-8">
        {glossary.map((g, i) => (
          <div
            key={i}
            className="grid gap-1 py-5 sm:grid-cols-[minmax(8rem,14rem)_1fr] sm:gap-6"
          >
            <dt className="font-display text-2xl font-bold leading-tight">
              <bdi>{g.term}</bdi>
            </dt>
            <dd className="leading-relaxed text-ink-soft">{g.definition}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Insights — accordion chapters
// ---------------------------------------------------------------------------

function firstSentence(text: string): string {
  const flat = text.replace(/\s+/g, " ").trim();
  const end = flat.search(/[.!?](\s|$)/);
  return end > 0 && end < 140
    ? flat.slice(0, end + 1)
    : `${flat.slice(0, 120)}…`;
}

export function Insights({
  report,
  users,
}: {
  report: AIReport;
  users: UserStats[];
}) {
  const { revealed, toggle } = useRevealed();
  // The first chapter starts open; the rest are teased.
  const isOpen = (key: string, i: number) =>
    i === 0 ? !revealed.has(`s:${key}:closed`) : revealed.has(`s:${key}`);

  return (
    <div className="space-y-6">
      {report.sections.map((s, i) => {
        const open = isOpen(s.key, i);
        const id = `section-${s.key}`;
        return (
          <section
            key={s.key}
            aria-labelledby={id}
            className="border-b border-line pb-6"
          >
            <h2
              id={id}
              className="font-display text-4xl font-bold leading-tight sm:text-5xl"
            >
              <button
                type="button"
                aria-expanded={open}
                aria-controls={`${id}-body`}
                onClick={() =>
                  toggle(i === 0 ? `s:${s.key}:closed` : `s:${s.key}`)
                }
                className="flex w-full items-start justify-between gap-4 text-start"
              >
                <span>
                  <span className="me-3 align-middle text-lg font-medium text-ink-faint tabular-nums">
                    {String(i + 1).padStart(2, "0")}
                  </span>
                  {s.title}
                </span>
                <ChevronDown
                  className={`mt-2 size-8 shrink-0 text-ink-soft transition-transform duration-300 ${open ? "rotate-180" : ""}`}
                  aria-hidden
                />
              </button>
            </h2>

            {!open && (
              <p className="mt-3 max-w-3xl text-lg text-ink-soft">
                {firstSentence(s.body)}{" "}
                <span className="font-semibold text-ink">להמשך…</span>
              </p>
            )}

            <div
              id={`${id}-body`}
              className={`accordion ${open ? "accordion-open" : ""}`}
              inert={!open}
            >
              <div className="overflow-hidden">
                <div className="pt-6">
                  <p className="mb-2 text-sm font-medium text-ink-soft">
                    {CRITIC_NAME}
                  </p>
                  <div className="bubble-in w-fit max-w-3xl space-y-4 rounded-[28px] bg-ink px-6 py-6 text-paper sm:px-9 sm:py-8">
                    <Paragraphs
                      text={s.body}
                      className="font-display text-xl leading-[1.7] sm:text-[1.4rem]"
                    />
                  </div>

                  {s.highlights.length > 0 && (
                    <ul className="mt-6 space-y-5 sm:ps-16">
                      {s.highlights.map((h, j) => (
                        <li key={j} className="flex flex-col items-end">
                          <figure className="bubble-out w-fit max-w-[92%] rounded-[22px] border border-line bg-card px-5 py-3.5 sm:max-w-[80%]">
                            <figcaption className="mb-1 flex items-center gap-2 text-sm font-semibold">
                              <span
                                className="size-2 rounded-full"
                                style={{
                                  background: userColor(users, h.author),
                                }}
                                aria-hidden
                              />
                              <bdi>{h.author}</bdi>
                            </figcaption>
                            <blockquote
                              className="text-lg leading-relaxed"
                              dir="auto"
                            >
                              <span className="marker">{h.quote}</span>
                            </blockquote>
                          </figure>
                          <p className="mt-2 max-w-[80%] text-end font-display text-lg leading-snug text-ink-soft">
                            {h.comment}
                          </p>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            </div>
          </section>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Verdict
// ---------------------------------------------------------------------------

export function Verdict({
  verdict,
  groupTitle,
}: {
  verdict: AIReport["verdict"];
  groupTitle: string;
}) {
  return (
    <section className="overflow-hidden rounded-[32px] bg-ink text-paper">
      <div className="grid gap-8 p-7 sm:grid-cols-[auto_1fr] sm:items-center sm:gap-12 sm:p-12">
        <div>
          <p className="text-white/60">פסק הדין</p>
          <p
            className="mt-1 w-fit font-display text-[7rem] font-black leading-[0.85] tabular-nums sm:text-[9rem]"
            dir="ltr"
          >
            {verdict.score}
            <span className="text-3xl font-bold text-white/50">/100</span>
          </p>
        </div>
        <div>
          <p className="inline-block rounded-full bg-roast px-4 py-1.5 font-semibold text-white">
            {verdict.label}
          </p>
          <p className="mt-5 font-display text-2xl leading-[1.55] sm:text-[1.7rem]">
            {verdict.text}
          </p>
          <div className="mt-6">
            <StoryButton
              inverted
              filename="verdict"
              card={() => ({
                kind: "verdict",
                groupTitle,
                score: verdict.score,
                label: verdict.label,
                text: verdict.text,
              })}
            />
          </div>
        </div>
      </div>
      <div className="h-2 bg-white/10" aria-hidden>
        <div
          className="h-full bg-marker"
          style={{ width: `${verdict.score}%` }}
        />
      </div>
    </section>
  );
}
