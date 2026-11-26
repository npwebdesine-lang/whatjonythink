"use client";

import { useEffect, useState } from "react";
import type { ChatProgress } from "@/lib/chatPipeline";
import { formatNumber } from "@/lib/format";
import { CRITIC_NAME } from "@/lib/shareText";

const LINES = [
  "קורא את כל ה״חחח״ שלכם. יש הרבה.",
  "סופר כמה פעמים מישהו כתב ״נדבר אח״כ״ ולא דיבר.",
  "מודד כמה זמן לקח לכם לענות. לא מחמיא.",
  "מחפש את ההודעה מ-3 בלילה שכולם מעמידים פנים שלא קרתה.",
  "מצליב בין ״אני בדרך״ לבין השעה שבה באמת הגעתם.",
  "מדרג את האימוג׳ים. 🙂 זה לא מה שאתם חושבים.",
  "בודק מי פותח שיחות ומי רק עונה ב-👍.",
  "מתייעץ עם עורך הדין שלי לפני שאני מפרסם.",
  "מכין את התארים. חלק מכם לא יאהבו.",
  "עוד רגע. גם אני צריך לעכל את זה.",
];

const INTERVAL_MS = 2800;
const VISIBLE = 4;

/** Live scan counter while the Web Worker streams through the file. */
function ScanProgress({
  phase,
  progress,
}: {
  phase: "reading" | "writing";
  progress: ChatProgress | null;
}) {
  const pct = phase === "writing" ? 100 : (progress?.percentage ?? 0);
  return (
    <div className="mt-6 rounded-3xl bg-white/[0.06] px-5 py-4">
      <div className="flex items-baseline justify-between gap-4">
        <p className="font-semibold" aria-live="polite">
          {phase === "writing"
            ? "הסריקה הסתיימה. עכשיו אני כותב את הדוח."
            : progress && progress.messagesProcessed > 0
              ? `נסרקו ${formatNumber(progress.messagesProcessed)} הודעות…`
              : "פותח את הקובץ…"}
        </p>
        <span className="text-sm tabular-nums text-white/60">{pct}%</span>
      </div>
      {phase === "reading" && progress?.currentYear && (
        <p className="mt-1 text-sm text-white/60">צולל לשנת {progress.currentYear}…</p>
      )}
      <div
        className="mt-3 h-2 overflow-hidden rounded-full bg-white/10"
        role="progressbar"
        aria-label="התקדמות הסריקה"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
      >
        <div
          className="h-full rounded-full bg-marker transition-[width] duration-300"
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

export default function LoadingScreen({
  onCancel,
  phase = "reading",
  progress = null,
}: {
  onCancel: () => void;
  phase?: "reading" | "writing";
  progress?: ChatProgress | null;
}) {
  const [count, setCount] = useState(1);

  useEffect(() => {
    const id = setInterval(() => setCount((c) => c + 1), INTERVAL_MS);
    return () => clearInterval(id);
  }, []);

  // Cycle through the lines forever, showing the latest few.
  const shown = Array.from({ length: Math.min(count, VISIBLE) }, (_, i) => {
    const n = count - Math.min(count, VISIBLE) + i;
    return { n, text: LINES[n % LINES.length] };
  });

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-ink text-paper">
      <div className="mx-auto flex w-full max-w-xl flex-1 flex-col px-5 pb-10 pt-16">
        <div className="flex items-center gap-3 border-b border-white/10 pb-5">
          <div className="grid size-11 place-items-center rounded-full bg-roast font-display text-xl font-bold text-white">
            ג
          </div>
          <div>
            <p className="font-semibold">{CRITIC_NAME}</p>
            <p className="text-sm text-white/60">מקליד…</p>
          </div>
        </div>

        <ScanProgress phase={phase} progress={progress} />

        <div
          className="flex flex-1 flex-col justify-end gap-3 py-8"
          aria-live="polite"
        >
          {shown.map(({ n, text }) => (
            <p
              key={n}
              className="animate-bubble bubble-in max-w-[85%] self-start rounded-3xl bg-white/[0.08] px-5 py-3.5 font-display text-xl leading-relaxed"
            >
              {text}
            </p>
          ))}
          <div
            className="bubble-in flex w-fit gap-1.5 self-start rounded-3xl bg-white/[0.08] px-5 py-4"
            aria-hidden
          >
            <span className="typing-dot size-2 rounded-full bg-white" />
            <span className="typing-dot size-2 rounded-full bg-white" />
            <span className="typing-dot size-2 rounded-full bg-white" />
          </div>
        </div>

        <div className="flex items-center justify-between gap-4 text-sm text-white/60">
          <p>
            {phase === "reading"
              ? "הקובץ נסרק על המכשיר שלכם ולא עולה לשרת."
              : "ג׳וני כותב לכם כתבה שלמה. זה לוקח בדרך כלל דקה עד שלוש."}
          </p>
          <button
            type="button"
            onClick={onCancel}
            className="rounded-full border border-white/20 px-4 py-2 text-white transition-colors hover:bg-white/10"
          >
            ביטול
          </button>
        </div>
      </div>
    </div>
  );
}
