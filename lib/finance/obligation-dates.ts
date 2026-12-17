import { FinanceError } from "./errors.ts";
import type { ObligationRecurrence } from "./types.ts";

const datePattern = /^(\d{4})-(\d{2})-(\d{2})$/;

export function assertCalendarDate(value: string) {
  const match = datePattern.exec(value);
  if (!match) throw new FinanceError("Date must use YYYY-MM-DD.", 400, "invalid_date");
  const [, yearText, monthText, dayText] = match;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    throw new FinanceError("Date must be a valid calendar date.", 400, "invalid_date");
  }
  return value;
}

export function calendarDateToUtc(value: string) {
  assertCalendarDate(value);
  return new Date(`${value}T00:00:00.000Z`);
}

export function formatCalendarDate(date: Date) {
  return date.toISOString().slice(0, 10);
}

export function addCalendarDays(value: string, days: number) {
  const date = calendarDateToUtc(value);
  date.setUTCDate(date.getUTCDate() + days);
  return formatCalendarDate(date);
}

export function calendarDayDifference(from: string, to: string) {
  return Math.round((calendarDateToUtc(to).getTime() - calendarDateToUtc(from).getTime()) / 86_400_000);
}

export function isValidTimeZone(timeZone: string) {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

export function calendarDateInTimeZone(instant: Date, timeZone: string) {
  if (!isValidTimeZone(timeZone)) throw new FinanceError("Time zone is invalid.", 400, "invalid_time_zone");
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(instant);
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((item) => item.type === type)?.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}

function daysInMonth(year: number, monthIndex: number) {
  return new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
}

export function generateOccurrenceDates(
  recurrence: ObligationRecurrence,
  startDate: string,
  endDate: string | null,
  rangeStart: string,
  rangeEnd: string,
) {
  [startDate, rangeStart, rangeEnd].forEach(assertCalendarDate);
  if (endDate) assertCalendarDate(endDate);
  if (rangeEnd < rangeStart) throw new FinanceError("Date range is invalid.", 400, "invalid_date_range");
  const effectiveStart = startDate > rangeStart ? startDate : rangeStart;
  const effectiveEnd = endDate && endDate < rangeEnd ? endDate : rangeEnd;
  if (effectiveEnd < effectiveStart) return [];
  if (recurrence.type === "one_time") {
    assertCalendarDate(recurrence.date);
    return recurrence.date >= effectiveStart && recurrence.date <= effectiveEnd ? [recurrence.date] : [];
  }
  if (!Number.isInteger(recurrence.dayOfMonth) || recurrence.dayOfMonth < 1 || recurrence.dayOfMonth > 31) {
    throw new FinanceError("Monthly due day must be between 1 and 31.", 400, "invalid_recurrence");
  }
  const cursor = calendarDateToUtc(effectiveStart);
  cursor.setUTCDate(1);
  const last = calendarDateToUtc(effectiveEnd);
  const result: string[] = [];
  while (cursor <= last) {
    const year = cursor.getUTCFullYear();
    const month = cursor.getUTCMonth();
    const day = Math.min(recurrence.dayOfMonth, daysInMonth(year, month));
    const candidate = formatCalendarDate(new Date(Date.UTC(year, month, day)));
    if (candidate >= effectiveStart && candidate <= effectiveEnd) result.push(candidate);
    cursor.setUTCMonth(cursor.getUTCMonth() + 1);
  }
  return result;
}

export function occurrenceDocumentId(obligationId: string, dueDate: string) {
  assertCalendarDate(dueDate);
  return `${obligationId}_${dueDate}`;
}
