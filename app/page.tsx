"use client";

import { useRef, useState, type DragEvent } from "react";
import { useRouter } from "next/navigation";
import { FileText, Upload, X } from "lucide-react";
import AliasMerger from "@/components/AliasMerger";
import LoadingScreen from "@/components/LoadingScreen";
import type { AliasMapping, ParticipantSummary } from "@/lib/aliasMerger";
import { CATEGORY_LABELS, type RelationshipCategory } from "@/lib/categories";
import type { AIReport } from "@/lib/openaiAnalyzer";
import { analyzeInWorker, discoverInWorker } from "@/lib/analyzeInWorker";
import type { ChatProgress } from "@/lib/chatPipeline";
import { saveResult, type AnalysisResult } from "@/lib/resultStore";
import type { AIPayload } from "@/lib/sampler";
import { CRITIC_NAME } from "@/lib/shareText";

const CATEGORIES = Object.entries(CATEGORY_LABELS) as Array<
  [RelationshipCategory, string]
>;
const ACCEPT = ".txt,.zip,text/plain,application/zip";

/** gzip the JSON when the browser can (≈4× smaller upload). */
async function encodePayload(
  payload: AIPayload,
): Promise<{ body: BodyInit; headers: Record<string, string> }> {
  const json = JSON.stringify(payload);
  if (typeof CompressionStream === "undefined") {
    return { body: json, headers: { "Content-Type": "application/json" } };
  }
  const stream = new Blob([json]).stream().pipeThrough(new CompressionStream("gzip"));
  return {
    body: await new Response(stream).blob(),
    headers: {
      "Content-Type": "application/octet-stream",
      "x-payload-encoding": "gzip",
    },
  };
}

function formatSize(bytes: number) {
  return bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export default function Home() {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  const [category, setCategory] = useState<RelationshipCategory | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [groupName, setGroupName] = useState("");
  const [dragging, setDragging] = useState(false);
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState<ChatProgress | null>(null);
  const [phase, setPhase] = useState<"reading" | "writing">("reading");
  const [error, setError] = useState<string | null>(null);
  /** Set once the file is scanned: the rename / merge step is showing. */
  const [review, setReview] = useState<ParticipantSummary[] | null>(null);

  const pickFile = (f: File | undefined) => {
    if (!f) return;
    if (!/\.(txt|zip)$/i.test(f.name)) {
      setError("צריך קובץ .txt או .zip — זה מה שוואטסאפ מייצר ב״ייצוא צ׳אט״.");
      return;
    }
    setError(null);
    setFile(f);
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    pickFile(e.dataTransfer.files[0]);
  };

  const beginWork = () => {
    setError(null);
    setProgress(null);
    setPhase("reading");
    setLoading(true);
    const controller = new AbortController();
    abortRef.current = controller;
    return controller;
  };

  /** First pass: find out who is in the chat, then ask who they really are. */
  const scanParticipants = async () => {
    if (!file || !category) return;
    const controller = beginWork();
    try {
      const participants = await discoverInWorker(file, {
        onProgress: setProgress,
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      setReview(participants);
      setLoading(false);
      window.scrollTo(0, 0);
    } catch (err) {
      if (controller.signal.aborted) return;
      setError(
        err instanceof Error ? err.message : "משהו השתבש בקריאת הקובץ. נסו שוב.",
      );
      setLoading(false);
    }
  };

  /** Second pass: the full analysis, under the names the user dictated. */
  const analyze = async (aliases: AliasMapping[]) => {
    if (!file || !category) return;
    const controller = beginWork();

    try {
      // Everything up to the AI step happens on this device, in a Web Worker:
      // the file is streamed, so even a 50 MB / 10-year export stays light.
      const { stats, payload } = await analyzeInWorker(file, {
        category,
        groupName,
        aliases,
        onProgress: setProgress,
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      setPhase("writing");

      const { body, headers } = await encodePayload(payload);
      const res = await fetch("/api/analyze", {
        method: "POST",
        headers,
        body,
        signal: controller.signal,
      });
      const data = (await res.json().catch(() => null)) as {
        report?: AIReport;
        error?: string;
      } | null;

      // The local stats are complete even if the AI step failed — show them anyway.
      const shared = {
        category,
        stats,
        groupName: groupName.trim() || undefined,
      };
      const result: AnalysisResult =
        res.ok && data?.report
          ? { ...shared, report: data.report }
          : {
              ...shared,
              report: null,
              error: data?.error ?? "ניתוח ה-AI נכשל. נסו שוב בעוד רגע.",
            };
      if (!saveResult(result))
        throw new Error(
          "הדפדפן לא הצליח לשמור את התוצאות. נסו בחלון רגיל (לא גלישה בסתר).",
        );
      router.push("/result");
    } catch (err) {
      if (controller.signal.aborted) return;
      setError(
        err instanceof Error ? err.message : "משהו השתבש בניתוח. נסו שוב.",
      );
      setLoading(false);
    }
  };

  const cancel = () => {
    abortRef.current?.abort();
    setLoading(false);
  };

  return (
    <main className="mx-auto w-full max-w-2xl flex-1 px-5 pb-20 pt-10 sm:pt-16">
      {loading && (
        <LoadingScreen onCancel={cancel} phase={phase} progress={progress} />
      )}

      <p className="font-display text-lg font-bold">מה {CRITIC_NAME} חושב</p>

      {review ? (
        <AliasMerger
          participants={review}
          error={error}
          onBack={() => {
            setError(null);
            setReview(null);
          }}
          onConfirm={(aliases) => void analyze(aliases)}
        />
      ) : (
      <>
      <section className="mt-12 sm:mt-16">
        <p className="mb-2 text-sm font-medium text-ink-soft">{CRITIC_NAME}</p>
        <h1 className="bubble-in w-fit max-w-[34rem] rounded-[28px] bg-ink px-6 py-5 font-display text-[2.1rem] font-bold leading-[1.15] text-paper sm:px-8 sm:py-7 sm:text-5xl sm:leading-[1.1]">
          שלחו לי את הצ׳אט. אני אגיד לכם מה אני באמת חושב.
        </h1>
        <p className="mt-6 max-w-[34rem] text-lg leading-relaxed text-ink-soft">
          מי מדבר יותר, מי עונה אחרי שלוש שעות, ומה ההודעה מ-2 בלילה אומרת
          עליכם. סטטיסטיקה מלאה, ואחריה הדעה שלי. היא לא תמיד נעימה.
        </p>
      </section>

      <form
        className="mt-14 space-y-10"
        onSubmit={(e) => {
          e.preventDefault();
          void scanParticipants();
        }}
      >
        <fieldset>
          <legend className="mb-4 font-display text-2xl font-bold">
            מה הקשר ביניכם?
          </legend>
          <div className="flex flex-wrap gap-2.5">
            {CATEGORIES.map(([value, label]) => (
              <label key={value} className="cursor-pointer">
                <input
                  type="radio"
                  name="category"
                  value={value}
                  checked={category === value}
                  onChange={() => setCategory(value)}
                  className="peer sr-only"
                />
                <span className="block rounded-full border border-line bg-card px-5 py-2.5 font-medium transition-colors hover:border-ink peer-checked:border-ink peer-checked:bg-ink peer-checked:text-paper peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-roast">
                  {label}
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        <div>
          <h2 className="mb-4 font-display text-2xl font-bold">קובץ הייצוא</h2>
          {file ? (
            <div className="flex items-center gap-4 rounded-[20px] border border-ink bg-card p-4">
              <div className="grid size-12 shrink-0 place-items-center rounded-2xl bg-bubble">
                <FileText className="size-6" aria-hidden />
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold" dir="auto">
                  {file.name}
                </p>
                <p className="text-sm text-ink-soft">{formatSize(file.size)}</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setFile(null);
                  if (inputRef.current) inputRef.current.value = "";
                }}
                className="grid size-10 place-items-center rounded-full text-ink-soft transition-colors hover:bg-paper hover:text-ink"
                aria-label="הסרת הקובץ"
              >
                <X className="size-5" aria-hidden />
              </button>
            </div>
          ) : (
            <label
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={onDrop}
              className={`flex cursor-pointer flex-col items-center rounded-[28px] border-2 border-dashed px-6 py-12 text-center transition-colors focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-roast ${
                dragging
                  ? "border-ink bg-bubble"
                  : "border-ink/25 bg-card hover:border-ink/50"
              }`}
            >
              <Upload className="size-8" aria-hidden />
              <span className="mt-4 text-lg font-semibold">
                גררו לכאן את קובץ הייצוא
              </span>
              <span className="mt-1 text-ink-soft">
                או{" "}
                <span className="font-medium text-ink underline underline-offset-4">
                  בחרו קובץ
                </span>{" "}
                (‎.txt או ‎.zip)
              </span>
              <input
                ref={inputRef}
                type="file"
                accept={ACCEPT}
                className="sr-only"
                onChange={(e) => pickFile(e.target.files?.[0])}
              />
            </label>
          )}

          <details className="group mt-4 text-ink-soft">
            <summary className="w-fit cursor-pointer font-medium text-ink underline-offset-4 hover:underline">
              איך מייצאים צ׳אט מוואטסאפ?
            </summary>
            <ol className="mt-3 list-decimal space-y-1.5 ps-5 leading-relaxed">
              <li>פותחים את הצ׳אט ולוחצים על השם שלו (או על ⋮ באנדרואיד).</li>
              <li>בוחרים ״ייצוא צ׳אט״, ואז ״ללא מדיה״.</li>
              <li>
                שומרים את הקובץ ומעלים אותו לכאן. אפשר להעלות את ה-ZIP כמו שהוא.
              </li>
            </ol>
          </details>
        </div>

        <div>
          <label htmlFor="groupName" className="mb-2 block font-medium">
            שם הקבוצה{" "}
            <span className="font-normal text-ink-faint">(לא חובה)</span>
          </label>
          <input
            id="groupName"
            value={groupName}
            onChange={(e) => setGroupName(e.target.value)}
            maxLength={100}
            placeholder="למשל: החבר׳ה מהצבא"
            className="w-full rounded-2xl border border-line bg-card px-4 py-3 placeholder:text-ink-faint focus:border-ink focus:outline-none"
          />
        </div>

        {error && (
          <p
            role="alert"
            className="rounded-2xl border border-roast/40 bg-roast/[0.07] px-4 py-3 font-medium text-roast-deep"
          >
            {error}
          </p>
        )}

        <div className="space-y-4">
          <button
            type="submit"
            disabled={!file || !category || loading}
            className="w-full rounded-full bg-ink px-8 py-4 text-lg font-semibold text-paper transition-colors hover:bg-ink/90 disabled:cursor-not-allowed disabled:bg-ink/30 sm:w-auto"
          >
            נתחו את הצ׳אט
          </button>
          {(!file || !category) && (
            <p className="text-sm text-ink-faint">
              {!category && !file
                ? "בחרו סוג קשר והעלו קובץ כדי להתחיל."
                : !category
                  ? "נשאר לבחור סוג קשר."
                  : "נשאר להעלות קובץ."}
            </p>
          )}
          <p className="max-w-[34rem] text-sm leading-relaxed text-ink-soft">
            הקובץ נקרא ומנותח על המכשיר שלכם ולא עולה לשום שרת. כדי לכתוב את
            הדוח, רק הסטטיסטיקה וקטעים נבחרים מהשיחה נשלחים ל-OpenAI, אחרי הסתרה
            של מספרי טלפון, מיילים וקישורים. הדוח שנוצר נשמר אצלנו 30 יום, כדי
            שהעלאה חוזרת של אותו צ׳אט תהיה מיידית, ואז נמחק.
          </p>
        </div>
      </form>
      </>
      )}
    </main>
  );
}
