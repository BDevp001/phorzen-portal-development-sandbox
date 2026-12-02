import { DomainError, type SupportCalendar } from "./model.js";

export function instant(value: unknown, field = "timestamp"): string {
  // Validate the source's local calendar components before Date.parse can
  // normalize an impossible day or 24:00 into a different provenance instant.
  // The explicit offset may legitimately cross a UTC day or year boundary.
  const match =
    typeof value === "string"
      ? /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(\.\d+)?)?(Z|([+-])(\d{2}):(\d{2}))$/.exec(
          value,
        )
      : null;
  const invalid = (): never => {
    throw new DomainError(
      "INVALID_TIME",
      `${field} needs a real calendar date/time with an explicit UTC offset or Z.`,
    );
  };
  if (!match) return invalid();
  const year = Number(match[1]),
    month = Number(match[2]),
    day = Number(match[3]);
  const hour = Number(match[4]),
    minute = Number(match[5]),
    second = Number(match[6] ?? 0);
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > (days[month - 1] ?? 0) ||
    hour > 23 ||
    minute > 59 ||
    second > 59 ||
    (match[8] !== "Z" && (Number(match[10]) > 23 || Number(match[11]) > 59))
  )
    return invalid();
  const parsed = Date.parse(value as string);
  if (!Number.isFinite(parsed)) return invalid();
  return new Date(parsed).toISOString();
}
export function localParts(at: string, timeZone: string) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
      weekday: "short",
    })
      .formatToParts(new Date(at))
      .map((p) => [p.type, p.value]),
  );
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    minute: Number(parts.hour) * 60 + Number(parts.minute),
    weekday: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(
      parts.weekday ?? "",
    ),
  };
}
export function staffCreditDay(occurredAt: string) {
  return localParts(occurredAt, "Asia/Karachi").date;
}
// Display must use explicitly configured practice zone. Address inference is not attempted.
export function practiceTime(at: string, timeZone: string) {
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(at));
}
export function businessMinutesBetween(
  start: string,
  end: string,
  calendar: SupportCalendar,
): number {
  const a = Date.parse(instant(start)),
    b = Date.parse(instant(end));
  if (b < a) throw new DomainError("INVALID_TIME", "End precedes start.");
  if (b - a > 366 * 86400000)
    throw new DomainError(
      "BOUNDED_CALENDAR",
      "Rehearsal calendar supports at most one year per query.",
    );
  let minutes = 0;
  // Iterate real instants so DST transitions never fabricate local minutes.
  for (let t = a; t < b; t += 60000) {
    const p = localParts(new Date(t).toISOString(), calendar.timeZone);
    if (
      calendar.weekdays.includes(p.weekday) &&
      !calendar.holidays.includes(p.date) &&
      p.minute >= calendar.openMinute &&
      p.minute < calendar.closeMinute
    )
      minutes += Math.min(60000, b - t) / 60000;
  }
  return minutes;
}
export function responseTargetMinutes(calendar: SupportCalendar) {
  const multiplier =
    calendar.response.unit === "minutes"
      ? 1
      : calendar.response.unit === "hours"
        ? 60
        : calendar.closeMinute - calendar.openMinute;
  return calendar.response.value * multiplier;
}
