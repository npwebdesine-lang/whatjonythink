"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";
import {
  CalendarHeatmap,
  Emojis,
  HourlyChart,
  Moments,
  Openers,
  ResponseTimes,
  TalkShare,
  Words,
} from "@/components/result/Charts";
import ExportStoryButton from "@/components/result/ExportStoryButton";
import {
  Awards,
  Essay,
  Glossary,
  Participants,
  Verdict,
} from "@/components/result/Report";
import ShareActions from "@/components/result/ShareActions";
import { CATEGORY_LABELS } from "@/lib/categories";
import { formatDate, formatNumber } from "@/lib/format";
import { clearResult, readResult, subscribeResult } from "@/lib/resultStore";
import { CRITIC_NAME } from "@/lib/shareText";

const noopSubscribe = () => () => {};

type Tab = "report" | "stats";

const TABS: Array<{ id: Tab; label: string }> = [
  { id: "report", label: `הדוח של ${CRITIC_NAME}` },
  { id: "stats", label: "המספרים" },
];

export default function ResultPage() {
  const router = useRouter();
  const hydrated = useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false,
  );
  const result = useSyncExternalStore(subscribeResult, readResult, () => null);
  const [tab, setTab] = useState<Tab>("report");

  // Results live in this tab's sessionStorage (they survive a refresh). A new
  // tab or a direct visit has nothing to show, so go back to the upload page.
  const missing = hydrated && !result;
  useEffect(() => {
    if (missing) router.replace("/");
  }, [missing, router]);

  if (!hydrated || !result) return <main className="flex-1" />;

  const { stats, report, category } = result;
  const { summary } = stats;
  // Without a written report there is only one thing to show.
  const active: Tab = report ? tab : "stats";

  const startOver = () => {
    clearResult();
    router.push("/");
  };

  const switchTo = (next: Tab) => {
    setTab(next);
    document
      .getElementById("result-tabs")
      ?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <main className="mx-auto w-full max-w-5xl flex-1 px-5 pb-28 pt-8 sm:px-8">
      {report && <ExportStoryButton result={result} report={report} />}

      <nav className="flex items-center justify-between gap-4">
        <Link href="/" className="font-display text-lg font-bold">
          מה {CRITIC_NAME} חושב
        </Link>
        <button
          type="button"
          onClick={startOver}
          className="rounded-full border border-ink/20 px-4 py-2 text-sm font-semibold transition-colors hover:border-ink"
        >
          ניתוח חדש
        </button>
      </nav>

      {/* Masthead */}
      <header className="mx-auto mt-14 max-w-3xl text-center sm:mt-20">
        <p className="text-lg text-ink-soft">
          {CATEGORY_LABELS[category]} ·{" "}
          {formatNumber(summary.totalMessages)} הודעות
        </p>
        <h1 className="mt-3 font-display text-5xl font-black leading-[1.05] sm:text-7xl">
          {report?.headline ?? "הצ׳אט שלכם, במספרים"}
        </h1>
        {report?.tagline && (
          <p className="mx-auto mt-5 max-w-2xl font-display text-2xl leading-snug text-roast-deep sm:text-3xl">
            {report.tagline}
          </p>
        )}
        <div className="mt-8 flex justify-center">
          <ShareActions result={result} />
        </div>
      </header>

      {!report && (
        <p
          role="status"
          className="mx-auto mt-10 max-w-2xl rounded-2xl border border-roast/40 bg-roast/[0.07] px-5 py-4 font-medium text-roast-deep"
        >
          {result.error ?? "הדוח המילולי לא נוצר."} הסטטיסטיקה למטה מלאה. כדי
          לקבל גם את הדוח, העלו את הקובץ שוב.
        </p>
      )}

      {/* Tabs */}
      {report && (
        <div
          id="result-tabs"
          className="sticky top-0 z-20 -mx-5 mt-14 scroll-mt-0 border-b border-line bg-paper/90 px-5 backdrop-blur sm:-mx-8 sm:px-8"
        >
          <div
            role="tablist"
            aria-label="תצוגת התוצאות"
            className="mx-auto flex max-w-2xl justify-center gap-2"
          >
            {TABS.map((t) => (
              <button
                key={t.id}
                id={`tab-${t.id}`}
                type="button"
                role="tab"
                aria-selected={active === t.id}
                aria-controls={`panel-${t.id}`}
                onClick={() => switchTo(t.id)}
                className={`-mb-px border-b-2 px-5 py-4 font-semibold transition-colors ${
                  active === t.id
                    ? "border-roast text-ink"
                    : "border-transparent text-ink-soft hover:text-ink"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {report && active === "report" && (
        <div id="panel-report" role="tabpanel" aria-labelledby="tab-report">
          <div className="mt-14">
            <Essay report={report} users={stats.users} />
          </div>

          <div className="mt-24">
            <Participants report={report} users={stats.users} />
          </div>

          {report.awards.length > 0 && (
            <div className="mt-24">
              <Awards report={report} users={stats.users} />
            </div>
          )}

          {report.glossary.length > 0 && (
            <div className="mt-24">
              <Glossary report={report} />
            </div>
          )}

          <div className="mt-24">
            <Verdict verdict={report.verdict} groupTitle={report.headline} />
          </div>

          <div className="mt-10 flex flex-col items-start gap-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="font-display text-xl">
              יש לכם חברים שצריכים לשמוע את זה?
            </p>
            <ShareActions result={result} />
          </div>

          <div className="mt-16 flex justify-center">
            <button
              type="button"
              onClick={() => switchTo("stats")}
              className="rounded-full border border-ink/20 px-6 py-3 font-semibold transition-colors hover:border-ink"
            >
              לראיות במספרים ←
            </button>
          </div>
        </div>
      )}

      {active === "stats" && (
        <section
          id="panel-stats"
          role={report ? "tabpanel" : undefined}
          aria-labelledby={report ? "tab-stats" : "stats-title"}
          className="mt-14 space-y-4"
        >
          <h2
            id="stats-title"
            className="mb-6 font-display text-4xl font-bold sm:text-5xl"
          >
            הראיות
          </h2>

          <dl className="mb-8 grid grid-cols-2 gap-x-6 gap-y-6 border-y border-line py-6 sm:grid-cols-4">
            <div>
              <dt className="text-sm text-ink-soft">הודעות</dt>
              <dd className="font-display text-3xl font-bold tabular-nums">
                {formatNumber(summary.totalMessages)}
              </dd>
            </div>
            <div>
              <dt className="text-sm text-ink-soft">משתתפים</dt>
              <dd className="font-display text-3xl font-bold tabular-nums">
                {summary.participants}
              </dd>
            </div>
            <div>
              <dt className="text-sm text-ink-soft">ימים פעילים</dt>
              <dd className="font-display text-3xl font-bold tabular-nums">
                {formatNumber(summary.activeDays)}
              </dd>
            </div>
            <div>
              <dt className="text-sm text-ink-soft">תקופה</dt>
              <dd className="pt-1.5 font-medium leading-snug">
                {summary.firstMessageAt && summary.lastMessageAt
                  ? `${formatDate(summary.firstMessageAt.slice(0, 10))} עד ${formatDate(summary.lastMessageAt.slice(0, 10))}`
                  : "לא ידוע"}
              </dd>
            </div>
          </dl>

          <CalendarHeatmap heatmap={stats.heatmap} />
          <div className="grid gap-4 lg:grid-cols-2">
            <TalkShare users={stats.users} total={summary.totalMessages} />
            <Openers
              users={stats.users}
              totalConversations={summary.totalConversations}
            />
          </div>
          <Moments stats={stats} />
          <div className="grid gap-4 lg:grid-cols-2">
            <ResponseTimes users={stats.users} />
            <HourlyChart histogram={stats.hourlyHistogram} />
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <Words words={stats.topWords} />
            <Emojis emojis={stats.topEmojis} />
          </div>

          {report && (
            <div className="flex justify-center pt-12">
              <button
                type="button"
                onClick={() => switchTo("report")}
                className="rounded-full bg-ink px-6 py-3 font-semibold text-paper transition-transform hover:scale-[1.03]"
              >
                לצפייה בדוח ←
              </button>
            </div>
          )}
        </section>
      )}
    </main>
  );
}
