/** Hebrew display helpers. Dates from the parser are wall-clock values in UTC. */

const dateFmt = new Intl.DateTimeFormat("he-IL", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});
const shortDateFmt = new Intl.DateTimeFormat("he-IL", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});
const monthFmt = new Intl.DateTimeFormat("he-IL", {
  month: "short",
  timeZone: "UTC",
});
const numberFmt = new Intl.NumberFormat("he-IL");

function toDate(value: string): Date {
  // "YYYY-MM-DD" and "YYYY-MM-DDTHH:mm:ss" (no zone) both mean wall-clock here.
  return new Date(value.length === 10 ? `${value}T00:00:00Z` : `${value}Z`);
}

export const formatDate = (value: string) => dateFmt.format(toDate(value));
export const formatShortDate = (value: string) =>
  shortDateFmt.format(toDate(value));
export const formatMonth = (value: string) => monthFmt.format(toDate(value));
export const formatNumber = (n: number) => numberFmt.format(n);

export function formatMinutes(minutes: number): string {
  if (minutes < 1) return `${Math.max(1, Math.round(minutes * 60))} שניות`;
  if (minutes < 60) return `${Math.round(minutes)} דק׳`;
  const hours = minutes / 60;
  if (hours < 24) return `${hours.toFixed(hours < 10 ? 1 : 0)} שעות`;
  return `${(hours / 24).toFixed(1)} ימים`;
}

export function formatDays(days: number): string {
  if (days < 1) return `${Math.round(days * 24)} שעות`;
  if (days < 2) return "יום אחד";
  return `${Math.round(days)} ימים`;
}

/** "HH:mm" of a wall-clock timestamp (UTC-encoded, see the parser). */
export function formatClock(ts: number): string {
  return new Date(ts).toISOString().slice(11, 16);
}

export function formatHour(hour: number): string {
  return `${String(hour).padStart(2, "0")}:00`;
}
