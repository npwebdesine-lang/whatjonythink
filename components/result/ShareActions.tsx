"use client";

import { useState } from "react";
import { Check, Copy, Share2 } from "lucide-react";
import type { AnalysisResult } from "@/lib/resultStore";
import { buildShareText, CRITIC_NAME } from "@/lib/shareText";

export default function ShareActions({
  result,
  inverted = false,
}: {
  result: AnalysisResult;
  inverted?: boolean;
}) {
  const [status, setStatus] = useState<"idle" | "copied" | "failed">("idle");

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(buildShareText(result));
      setStatus("copied");
    } catch {
      setStatus("failed");
    }
    setTimeout(() => setStatus("idle"), 2500);
  };

  const share = async () => {
    const text = buildShareText(result);
    if (navigator.share) {
      try {
        await navigator.share({
          title: `מה ${CRITIC_NAME} חושב על הצ׳אט שלנו`,
          text,
        });
        return;
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
      }
    }
    await copy();
  };

  const primary = inverted
    ? "bg-paper text-ink hover:bg-white"
    : "bg-ink text-paper hover:bg-ink/90";
  const secondary = inverted
    ? "border-white/25 text-paper hover:bg-white/10"
    : "border-ink/20 text-ink hover:border-ink";

  return (
    <div className="flex flex-wrap items-center gap-3">
      <button
        type="button"
        onClick={share}
        className={`inline-flex items-center gap-2 rounded-full px-5 py-3 font-semibold transition-colors ${primary}`}
      >
        <Share2 className="size-5" aria-hidden />
        שיתוף הדוח
      </button>
      <button
        type="button"
        onClick={copy}
        className={`inline-flex items-center gap-2 rounded-full border px-5 py-3 font-semibold transition-colors ${secondary}`}
      >
        {status === "copied" ? (
          <Check className="size-5" aria-hidden />
        ) : (
          <Copy className="size-5" aria-hidden />
        )}
        {status === "copied" ? "הדוח הועתק" : "העתקת הדוח"}
      </button>
      <span className="sr-only" aria-live="polite">
        {status === "copied"
          ? "הדוח הועתק ללוח"
          : status === "failed"
            ? "ההעתקה נכשלה"
            : ""}
      </span>
      {status === "failed" && (
        <span className="text-sm text-roast-deep">ההעתקה נכשלה. נסו שוב.</span>
      )}
    </div>
  );
}
