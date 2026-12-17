import { FinanceError } from "./errors.ts";
import { assertCalendarDate, isValidTimeZone } from "./obligation-dates.ts";
import { parseMoneyToMinor } from "./money.ts";
import {
  obligationCategories,
  type CreateObligationInput,
  type ObligationAmountCertainty,
  type ObligationCategory,
  type ObligationRecurrence,
  type UpdateObligationInput,
  type UpdateOccurrenceInput,
} from "./types.ts";

type UnknownRecord = Record<string, unknown>;
const identifierPattern = /^[A-Za-z0-9_-]{1,128}$/;

function record(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new FinanceError("Invalid request body.", 400, "invalid_request");
  return value as UnknownRecord;
}

function text(value: unknown, field: string, maximum: number, nullable = false) {
  if (nullable && (value === null || value === undefined || value === "")) return null;
  if (typeof value !== "string" || !value.trim() || value.trim().length > maximum) {
    throw new FinanceError(`${field} is invalid.`, 400, "invalid_request");
  }
  return value.trim();
}

function identifier(value: unknown, field: string, nullable = false) {
  if (nullable && (value === null || value === undefined || value === "")) return null;
  if (typeof value !== "string" || !identifierPattern.test(value)) throw new FinanceError(`${field} is invalid.`, 400, "invalid_request");
  return value;
}

function boolean(value: unknown, field: string) {
  if (typeof value !== "boolean") throw new FinanceError(`${field} must be a boolean.`, 400, "invalid_request");
  return value;
}

function positiveMoney(value: unknown, field: string, nullable = false) {
  if (nullable && (value === null || value === undefined || value === "")) return null;
  if (typeof value !== "string") throw new FinanceError(`${field} is required.`, 400, "invalid_money");
  try {
    const amount = parseMoneyToMinor(value);
    if (amount <= 0) throw new Error(`${field} must be greater than zero.`);
    return amount;
  } catch (error) {
    throw new FinanceError(error instanceof Error ? error.message : `${field} is invalid.`, 400, "invalid_money");
  }
}

function date(value: unknown, field: string, nullable = false) {
  if (nullable && (value === null || value === undefined || value === "")) return null;
  if (typeof value !== "string") throw new FinanceError(`${field} is required.`, 400, "invalid_date");
  return assertCalendarDate(value);
}

function version(value: unknown) {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1) throw new FinanceError("expectedVersion is invalid.", 400, "invalid_request");
  return value;
}

function priority(value: unknown) {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > 1000) throw new FinanceError("Funding priority must be from 1 through 1000.", 400, "invalid_request");
  return value;
}

function timeZone(value: unknown) {
  if (typeof value !== "string" || value.length > 100 || !isValidTimeZone(value)) throw new FinanceError("Time zone is invalid.", 400, "invalid_time_zone");
  return value;
}

function recurrence(body: UnknownRecord): ObligationRecurrence {
  if (body.recurrenceType === "monthly") {
    if (typeof body.dayOfMonth !== "number" || !Number.isInteger(body.dayOfMonth) || body.dayOfMonth < 1 || body.dayOfMonth > 31) {
      throw new FinanceError("Due day must be between 1 and 31.", 400, "invalid_recurrence");
    }
    return { type: "monthly", dayOfMonth: body.dayOfMonth };
  }
  if (body.recurrenceType === "one_time") return { type: "one_time", date: date(body.oneTimeDate, "One-time date") as string };
  throw new FinanceError("Recurrence type is invalid.", 400, "invalid_recurrence");
}

function common(body: UnknownRecord) {
  const category = body.category;
  if (typeof category !== "string" || !obligationCategories.includes(category as ObligationCategory)) throw new FinanceError("Category is invalid.", 400, "invalid_request");
  const certainty = body.amountCertainty;
  if (certainty !== "fixed" && certainty !== "estimate") throw new FinanceError("Amount certainty is invalid.", 400, "invalid_request");
  const startDate = date(body.startDate, "Start date") as string;
  const endDate = date(body.endDate, "End date", true);
  if (endDate && endDate < startDate) throw new FinanceError("End date cannot precede start date.", 400, "invalid_date_range");
  const recurrenceRule = recurrence(body);
  if (recurrenceRule.type === "one_time" && (recurrenceRule.date < startDate || (endDate && recurrenceRule.date > endDate))) {
    throw new FinanceError("One-time due date must fall within the obligation date range.", 400, "invalid_date_range");
  }
  return {
    name: text(body.name, "Obligation name", 100) as string,
    category: category as ObligationCategory,
    expectedAmountMinor: positiveMoney(body.expectedAmount, "Expected amount") as number,
    amountCertainty: certainty as ObligationAmountCertainty,
    recurrence: recurrenceRule,
    startDate,
    endDate,
    accountId: identifier(body.accountId, "accountId", true),
    fundingBucketId: identifier(body.fundingBucketId, "fundingBucketId", true),
    fundingPriority: priority(body.fundingPriority),
    isAutopay: boolean(body.isAutopay, "isAutopay"),
    isSubscription: boolean(body.isSubscription, "isSubscription"),
    notificationsEnabled: boolean(body.notificationsEnabled, "notificationsEnabled"),
    notes: text(body.notes, "Notes", 1000, true),
    timeZone: timeZone(body.timeZone),
  };
}

export function parseCreateObligation(value: unknown): CreateObligationInput {
  const body = record(value);
  return { operationId: identifier(body.operationId, "operationId") as string, ...common(body) };
}

export function parseUpdateObligation(value: unknown): UpdateObligationInput {
  const body = record(value);
  return {
    ...common(body),
    isActive: boolean(body.isActive, "isActive"),
    expectedVersion: version(body.expectedVersion),
    effectiveDate: date(body.effectiveDate, "Effective date") as string,
  };
}

export function parseOccurrenceUpdate(value: unknown): UpdateOccurrenceInput {
  const body = record(value);
  const actions = ["record_payment", "correct_payment", "skip", "cancel", "restore", "override_amount"] as const;
  if (typeof body.action !== "string" || !actions.includes(body.action as typeof actions[number])) throw new FinanceError("Occurrence action is invalid.", 400, "invalid_request");
  return {
    operationId: identifier(body.operationId, "operationId") as string,
    action: body.action as typeof actions[number],
    expectedVersion: version(body.expectedVersion),
    actualPaymentMinor: positiveMoney(body.actualPayment, "Actual payment", true),
    paidDate: date(body.paidDate, "Payment date", true),
    note: text(body.note, "Note", 1000, true),
    overrideAmountMinor: positiveMoney(body.overrideAmount, "Override amount", true),
  };
}

export function parseObligationIdentifier(value: unknown, field: string) {
  return identifier(value, field) as string;
}

export function parseObligationRange(url: string) {
  const search = new URL(url).searchParams;
  const asOfDate = date(search.get("asOf"), "asOf") as string;
  const dateFrom = date(search.get("from") ?? asOfDate, "from") as string;
  const dateTo = date(search.get("to"), "to") as string;
  const zone = timeZone(search.get("timeZone") ?? "UTC");
  const category = search.get("category");
  if (category && !obligationCategories.includes(category as ObligationCategory)) throw new FinanceError("Category is invalid.", 400, "invalid_request");
  return { asOfDate, dateFrom, dateTo, timeZone: zone, category, includeCompleted: search.get("completed") === "true" };
}

export function parseMigrationRequest(value: unknown) {
  const body = record(value);
  return { asOfDate: date(body.asOfDate, "asOfDate") as string, timeZone: timeZone(body.timeZone) };
}
