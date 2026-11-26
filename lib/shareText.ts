import { CATEGORY_LABELS } from "./categories";
import { formatDate, formatMinutes, formatNumber } from "./format";
import type { AnalysisResult } from "./resultStore";

export const CRITIC_NAME = "ג׳וני";

/** Plain-text version of the report, for copying or the native share sheet. */
export function buildShareText({
  category,
  stats,
  report,
}: AnalysisResult): string {
  const lines: string[] = [];

  if (report) {
    lines.push(
      `${report.group.title}`,
      report.group.tagline,
      "",
      report.group.description,
      "",
    );
  } else {
    lines.push(`הצ׳אט שלנו לפי ${CRITIC_NAME}`, "");
  }

  lines.push(
    `${CATEGORY_LABELS[category]} · ${formatNumber(stats.summary.totalMessages)} הודעות · ${stats.summary.participants} משתתפים`,
  );
  if (stats.peakDay) {
    lines.push(
      `יום השיא: ${formatDate(stats.peakDay.date)} (${formatNumber(stats.peakDay.count)} הודעות)`,
    );
  }
  if (stats.topOpener) lines.push(`פותח/ת השיחות: ${stats.topOpener.name}`);
  const fastest = [...stats.users]
    .filter((u) => u.medianResponseMinutes !== null)
    .sort((a, b) => a.medianResponseMinutes! - b.medianResponseMinutes!)[0];
  if (fastest)
    lines.push(
      `הכי מהיר/ה לענות: ${fastest.name} (${formatMinutes(fastest.medianResponseMinutes!)} בחציון)`,
    );

  if (report) {
    lines.push("", "המשתתפים:");
    for (const p of report.participants)
      lines.push(`${p.emoji} ${p.name} — ${p.title}`);
    lines.push(
      "",
      `פסק הדין: ${report.verdict.score}/100 · ${report.verdict.label}`,
      report.verdict.text,
    );
  }

  lines.push("", `נותח על ידי מה ${CRITIC_NAME} חושב`);
  return lines.join("\n");
}
