export const categories = [
  "Power tools",
  "Garden",
  "Kitchen",
  "Camping",
  "Hand tools",
  "Other",
] as const;
export const conditions = ["Like new", "Good", "Well used"] as const;
export const states = [
  "requested",
  "approved",
  "declined",
  "withdrawn",
  "cancelled",
  "expired",
  "returned",
] as const;
export type Category = (typeof categories)[number];
export type Condition = (typeof conditions)[number];
export type Status = (typeof states)[number];
export type Range = { start: string; end: string };

export function day(ms = Date.now()) {
  return new Date(ms).toISOString().slice(0, 10);
}
export function offset(from: string, days: number) {
  return day(Date.parse(from) + 86400000 * days);
}
export function validDate(date: string) {
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(date) &&
    Number.isFinite(Date.parse(date)) &&
    day(Date.parse(date)) === date
  );
}
export function invalidRange({ start, end }: Range, today: string) {
  if (!validDate(start) || !validDate(end)) return "Choose two real dates.";
  if (start < today) return "Start today or later.";
  if (end < start) return "Return on or after the first day.";
  if (end > offset(start, 29)) return "Borrow for up to 30 days.";
  if (start > offset(today, 365)) return "Start within the next year.";
}
export function overlaps(a: Range, b: Range) {
  return a.start <= b.end && b.start <= a.end;
}
