"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useSyncExternalStore } from "react";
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
  Glossary,
  Insights,
  Participants,
  Verdict,
} from "@/components/result/Report";
import ShareActions from "@/components/result/ShareActions";
import { CATEGORY_LABELS } from "@/lib/categories";
import { formatDate, formatNumber } from "@/lib/format";
import { clearResult, readResult, subscribeResult } from "@/lib/resultStore";
import { CRITIC_NAME } from "@/lib/shareText";

const noopSubscribe = () => () => {};

export default function ResultPage() {
  const router = useRouter();
  const hydrated = useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false,
  );
  const result = useSyncExternalStore(subscribeResult, readResult, () => null);

  // Results live in this tab's sessionStorage (they survive a refresh). A new
  // tab or a direct visit has nothing to show, so go back to the upload page.
  const missing = hydrated && !result;
  useEffect(() => {
    if (missing) router.replace("/");
  }, [missing, router]);

  if (!hydrated || !result) return <main className="flex-1" />;

  const { stats, report, category } = result;
  const { summary } = stats;

  const startOver = () => {
    clearResult();
    router.push("/");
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

      {/* Header */}
      <header className="mt-14 sm:mt-20">
        <p className="text-lg text-ink-soft">{CATEGORY_LABELS[category]}</p>
        <h1 className="mt-2 max-w-4xl font-display text-5xl font-black leading-[1.02] sm:text-7xl">
          {report?.group.title ?? "הצ׳אט שלכם, במספרים"}
        </h1>
        {report && (
          <>
            <p className="mt-5 max-w-3xl font-display text-2xl leading-snug text-roast-deep sm:text-3xl">
              {report.group.tagline}
            </p>
            <p className="mt-6 max-w-[38rem] text-lg leading-relaxed text-ink-soft">
              {report.group.description}
            </p>
          </>
        )}

        <dl className="mt-10 grid grid-cols-2 gap-x-6 gap-y-6 border-y border-line py-6 sm:grid-cols-4">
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

        <div className="mt-8">
          <ShareActions result={result} />
        </div>
      </header>

      {!report && (
        <p
          role="status"
          className="mt-10 rounded-2xl border border-roast/40 bg-roast/[0.07] px-5 py-4 font-medium text-roast-deep"
        >
          {result.error ?? "הדוח המילולי לא נוצר."} הסטטיסטיקה למטה מלאה. כדי
          לקבל גם את הדוח, העלו את הקובץ שוב.
        </p>
      )}

      {/* Stats dashboard */}
      <section className="mt-20 space-y-4" aria-labelledby="stats-title">
        <h2
          id="stats-title"
          className="mb-6 font-display text-4xl font-bold sm:text-5xl"
        >
          הראיות
        </h2>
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
      </section>

      {report && (
        <>
          <div className="mt-24">
            <Participants report={report} users={stats.users} />
          </div>

          {report.awards?.length > 0 && (
            <div className="mt-24">
              <Awards report={report} users={stats.users} />
            </div>
          )}

          <div className="mt-24">
            <Insights report={report} users={stats.users} />
          </div>

          {report.glossary?.length > 0 && (
            <div className="mt-24">
              <Glossary report={report} />
            </div>
          )}

          <div className="mt-24">
            <Verdict verdict={report.verdict} groupTitle={report.group.title} />
          </div>

          <div className="mt-10 flex flex-col items-start gap-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="font-display text-xl">
              יש לכם חברים שצריכים לשמוע את זה?
            </p>
            <ShareActions result={result} />
          </div>
        </>
      )}
    </main>
  );
}
