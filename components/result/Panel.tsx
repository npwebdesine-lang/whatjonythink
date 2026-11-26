import type { ReactNode } from "react";

export default function Panel({
  title,
  note,
  action,
  children,
  className = "",
}: {
  title: string;
  note?: ReactNode;
  /** Optional control shown next to the title (e.g. a share button). */
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={`rounded-[24px] border border-line bg-card p-5 sm:p-7 ${className}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h3 className="font-display text-2xl font-bold leading-tight">
          {title}
        </h3>
        {action}
      </div>
      {note && <p className="mt-1 text-ink-soft">{note}</p>}
      <div className="mt-6">{children}</div>
    </section>
  );
}
