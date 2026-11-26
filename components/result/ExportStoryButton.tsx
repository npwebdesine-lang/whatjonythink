"use client";

import { useRef, useState } from "react";
import { LoaderCircle, Share2 } from "lucide-react";
import ShareableExportCard, {
  EXPORT_HEIGHT,
  EXPORT_WIDTH,
} from "@/components/ShareableExportCard";
import type { AIReport } from "@/lib/openaiAnalyzer";
import type { AnalysisResult } from "@/lib/resultStore";
import { downloadBlob } from "@/lib/storyCanvas";

const FILE_NAME = "brandon-report.png";

async function captureCard(node: HTMLElement): Promise<File> {
  // Loaded on demand: the library is browser-only and most visitors won't use it.
  const { default: domToImage } = await import("dom-to-image-more");
  await document.fonts.ready;
  const dataUrl = await domToImage.toPng(node, {
    width: EXPORT_WIDTH,
    height: EXPORT_HEIGHT,
  });
  const blob = await (await fetch(dataUrl)).blob();
  return new File([blob], FILE_NAME, { type: "image/png" });
}

/** Share sheet on phones; a desktop share dialog is less useful than the file. */
function canUseShareSheet(file: File): boolean {
  return (
    window.matchMedia("(pointer: coarse)").matches &&
    Boolean(navigator.canShare?.({ files: [file] }))
  );
}

type Status = "idle" | "rendering" | "ready" | "failed";

const LABELS: Record<Status, string> = {
  idle: "שתף את הדוח",
  rendering: "מכין את התמונה…",
  // Browsers can refuse to share if rendering outlasted the original tap.
  ready: "התמונה מוכנה. לחצו לשיתוף",
  failed: "לא הצלחתי. נסו שוב",
};

export default function ExportStoryButton({
  result,
  report,
}: {
  result: AnalysisResult;
  report: AIReport;
}) {
  const cardRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<File | null>(null);
  const [status, setStatus] = useState<Status>("idle");

  const exportToImage = async () => {
    if (status === "rendering" || !cardRef.current) return;
    setStatus("rendering");
    try {
      fileRef.current ??= await captureCard(cardRef.current);
      const file = fileRef.current;

      if (canUseShareSheet(file)) {
        try {
          await navigator.share({ files: [file] });
          setStatus("idle");
          return;
        } catch (error) {
          if (error instanceof DOMException) {
            if (error.name === "AbortError") {
              setStatus("idle");
              return;
            }
            if (error.name === "NotAllowedError") {
              setStatus("ready");
              return;
            }
          }
        }
      }

      downloadBlob(file, FILE_NAME);
      setStatus("idle");
    } catch {
      setStatus("failed");
    }
  };

  return (
    <>
      {/* fixed, not absolute: in RTL an absolute box at left:-9999px would add
          a horizontal scrollbar to the page. */}
      <div
        aria-hidden
        inert
        style={{ position: "fixed", top: 0, left: -9999, pointerEvents: "none" }}
      >
        <ShareableExportCard ref={cardRef} result={result} report={report} />
      </div>

      <div className="pointer-events-none fixed inset-x-0 bottom-[max(1.25rem,env(safe-area-inset-bottom))] z-40 flex justify-center px-5">
        <button
          type="button"
          onClick={exportToImage}
          disabled={status === "rendering"}
          aria-live="polite"
          className="export-glow pointer-events-auto inline-flex items-center gap-2.5 rounded-full bg-roast px-7 py-4 text-lg font-bold text-white transition-transform hover:scale-[1.03] disabled:cursor-wait disabled:hover:scale-100"
        >
          {status === "rendering" ? (
            <LoaderCircle className="size-5 animate-spin" aria-hidden />
          ) : (
            <Share2 className="size-5" aria-hidden />
          )}
          {LABELS[status]}
        </button>
      </div>
    </>
  );
}
