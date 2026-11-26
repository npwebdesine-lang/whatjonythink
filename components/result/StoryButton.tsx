"use client";

import { useEffect, useRef, useState } from "react";
import { Download, ImageDown, LoaderCircle, Share2, X } from "lucide-react";
import {
  downloadBlob,
  renderStory,
  shareOrDownload,
  type StoryCard,
} from "@/lib/storyCanvas";

/**
 * "Share as story" button: renders a 9:16 PNG of one section and opens a
 * preview sheet with share / download actions.
 */
export default function StoryButton({
  card,
  filename,
  label = "שיתוף כסטורי",
  inverted = false,
}: {
  card: () => StoryCard;
  filename: string;
  label?: string;
  inverted?: boolean;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [image, setImage] = useState<{ blob: Blob; url: string } | null>(null);
  const [error, setError] = useState(false);

  useEffect(
    () => () => {
      if (image) URL.revokeObjectURL(image.url);
    },
    [image],
  );

  const open = async () => {
    setBusy(true);
    setError(false);
    try {
      const blob = await renderStory(card());
      setImage((prev) => {
        if (prev) URL.revokeObjectURL(prev.url);
        return { blob, url: URL.createObjectURL(blob) };
      });
      dialogRef.current?.showModal();
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  };

  const close = () => dialogRef.current?.close();
  const file = `${filename}.png`;

  return (
    <>
      <button
        type="button"
        onClick={open}
        disabled={busy}
        className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-sm font-semibold transition-colors disabled:opacity-60 ${
          inverted
            ? "border-white/25 text-paper hover:bg-white/10"
            : "border-ink/20 text-ink hover:border-ink"
        }`}
      >
        {busy ? (
          <LoaderCircle className="size-4 animate-spin" aria-hidden />
        ) : (
          <ImageDown className="size-4" aria-hidden />
        )}
        {label}
      </button>
      {error && (
        <span role="status" className="text-sm text-roast-deep">
          לא הצלחתי ליצור תמונה.
        </span>
      )}

      <dialog
        ref={dialogRef}
        onClick={(e) => e.target === dialogRef.current && close()}
        className="m-auto max-h-[94dvh] w-[min(92vw,26rem)] rounded-[28px] bg-card p-0 text-ink backdrop:bg-ink/70 backdrop:backdrop-blur-sm"
        aria-label="תצוגה מקדימה של הסטורי"
      >
        <div className="flex items-center justify-between px-5 pb-3 pt-4">
          <p className="font-display text-xl font-bold">הסטורי שלכם</p>
          <button
            type="button"
            onClick={close}
            className="grid size-9 place-items-center rounded-full text-ink-soft hover:bg-paper hover:text-ink"
            aria-label="סגירה"
          >
            <X className="size-5" aria-hidden />
          </button>
        </div>
        {image && (
          // eslint-disable-next-line @next/next/no-img-element -- local blob URL
          <img
            src={image.url}
            alt="תמונת סטורי לשיתוף"
            className="mx-auto aspect-[9/16] max-h-[68dvh] w-auto rounded-2xl border border-line"
          />
        )}
        <div className="flex gap-2 p-5">
          <button
            type="button"
            onClick={() => image && void shareOrDownload(image.blob, file)}
            className="inline-flex flex-1 items-center justify-center gap-2 rounded-full bg-ink px-5 py-3 font-semibold text-paper hover:bg-ink/90"
          >
            <Share2 className="size-5" aria-hidden />
            שיתוף
          </button>
          <button
            type="button"
            onClick={() => image && downloadBlob(image.blob, file)}
            className="inline-flex items-center justify-center gap-2 rounded-full border border-ink/20 px-5 py-3 font-semibold hover:border-ink"
          >
            <Download className="size-5" aria-hidden />
            הורדה
          </button>
        </div>
      </dialog>
    </>
  );
}
