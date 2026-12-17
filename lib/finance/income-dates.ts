import { FinanceError } from "./errors.ts";
import {
  addCalendarDays,
  assertCalendarDate,
  calendarDateToUtc,
  calendarDayDifference,
  formatCalendarDate,
} from "./obligation-dates.ts";
import type { IncomeRecurrence } from "./types.ts";

function daysInMonth(year: number, monthIndex: number) {
  return new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
}

function clampedDate(year: number, monthIndex: number, day: number) {
  return formatCalendarDate(new Date(Date.UTC(year, monthIndex, Math.min(day, daysInMonth(year, monthIndex)))));
}

export function validateIncomeRecurrence(recurrence: IncomeRecurrence) {
  if (recurrence.type === "weekly") {
    if (![1, 2].includes(recurrence.intervalWeeks) || !Number.isInteger(recurrence.weekday)
      || recurrence.weekday < 0 || recurrence.weekday > 6) {
      throw new FinanceError("Weekly income recurrence is invalid.", 400, "invalid_recurrence");
    }
  } else if (recurrence.type === "semimonthly") {
    if (!Number.isInteger(recurrence.firstDay) || !Number.isInteger(recurrence.secondDay)
      || recurrence.firstDay < 1 || recurrence.secondDay > 31 || recurrence.firstDay >= recurrence.secondDay) {
      throw new FinanceError("Semimonthly pay days must be two increasing days from 1 through 31.", 400, "invalid_recurrence");
    }
  } else if (recurrence.type === "monthly") {
    if (!Number.isInteger(recurrence.dayOfMonth) || recurrence.dayOfMonth < 1 || recurrence.dayOfMonth > 31) {
      throw new FinanceError("Monthly pay day must be from 1 through 31.", 400, "invalid_recurrence");
    }
  } else {
    assertCalendarDate(recurrence.date);
  }
  return recurrence;
}

export function generateIncomeOccurrenceDates(
  recurrence: IncomeRecurrence,
  startDate: string,
  endDate: string | null,
  rangeStart: string,
  rangeEnd: string,
) {
  validateIncomeRecurrence(recurrence);
  [startDate, rangeStart, rangeEnd].forEach(assertCalendarDate);
  if (endDate) assertCalendarDate(endDate);
  if (rangeEnd < rangeStart) throw new FinanceError("Date range is invalid.", 400, "invalid_date_range");
  const effectiveStart = startDate > rangeStart ? startDate : rangeStart;
  const effectiveEnd = endDate && endDate < rangeEnd ? endDate : rangeEnd;
  if (effectiveEnd < effectiveStart) return [];
  if (recurrence.type === "one_time") {
    return recurrence.date >= effectiveStart && recurrence.date <= effectiveEnd ? [recurrence.date] : [];
  }
  if (recurrence.type === "weekly") {
    let first = startDate;
    const startWeekday = calendarDateToUtc(first).getUTCDay();
    first = addCalendarDays(first, (recurrence.weekday - startWeekday + 7) % 7);
    const step = recurrence.intervalWeeks * 7;
    if (first < effectiveStart) {
      const elapsed = calendarDayDifference(first, effectiveStart);
      first = addCalendarDays(first, Math.ceil(elapsed / step) * step);
    }
    const result: string[] = [];
    for (let value = first; value <= effectiveEnd; value = addCalendarDays(value, step)) result.push(value);
    return result;
  }
  const cursor = calendarDateToUtc(effectiveStart);
  cursor.setUTCDate(1);
  const last = calendarDateToUtc(effectiveEnd);
  const result: string[] = [];
  while (cursor <= last) {
    const year = cursor.getUTCFullYear();
    const month = cursor.getUTCMonth();
    const candidates = recurrence.type === "monthly"
      ? [clampedDate(year, month, recurrence.dayOfMonth)]
      : [...new Set([
          clampedDate(year, month, recurrence.firstDay),
          clampedDate(year, month, recurrence.secondDay),
        ])];
    for (const candidate of candidates) {
      if (candidate >= effectiveStart && candidate <= effectiveEnd) result.push(candidate);
    }
    cursor.setUTCMonth(cursor.getUTCMonth() + 1);
  }
  return result;
}

export function incomeOccurrenceDocumentId(scheduleId: string, scheduledDate: string) {
  assertCalendarDate(scheduledDate);
  return `${scheduleId}_${scheduledDate}`;
}
