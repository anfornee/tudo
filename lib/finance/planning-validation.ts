import { FinanceError } from "./errors.ts";
import { validateIncomeRecurrence } from "./income-dates.ts";
import { parseMoneyToMinor } from "./money.ts";
import { assertCalendarDate, calendarDayDifference, isValidTimeZone } from "./obligation-dates.ts";
import { executionForAllocationType, paycheckAllocationTypes } from "./paycheck-calculations.ts";
import type {
  CorrectIncomeReceiptInput,
  CreateIncomeScheduleInput,
  IncomeRecurrence,
  PaycheckAllocationType,
  PaycheckPlanLine,
  RecordIncomeReceiptInput,
  SavePaycheckPlanInput,
  TransitionPaycheckPlanInput,
  UpdateIncomeOccurrenceInput,
  UpdateIncomeScheduleInput,
} from "./types.ts";

type UnknownRecord = Record<string, unknown>;
const identifierPattern = /^[A-Za-z0-9_-]{1,128}$/;
const maximumPlanningRangeDays = 732;

function record(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new FinanceError("Invalid request body.", 400, "invalid_request");
  }
  return value as UnknownRecord;
}

function identifier(value: unknown, field: string, nullable = false) {
  if (nullable && (value === null || value === undefined || value === "")) return null;
  if (typeof value !== "string" || !identifierPattern.test(value)) {
    throw new FinanceError(`${field} is invalid.`, 400, "invalid_request");
  }
  return value;
}

function text(value: unknown, field: string, maximum: number, nullable = false) {
  if (nullable && (value === null || value === undefined || value === "")) return null;
  if (typeof value !== "string" || !value.trim() || value.trim().length > maximum) {
    throw new FinanceError(`${field} must be between 1 and ${maximum} characters.`, 400, "invalid_request");
  }
  return value.trim();
}

function boolean(value: unknown, field: string) {
  if (typeof value !== "boolean") throw new FinanceError(`${field} must be a boolean.`, 400, "invalid_request");
  return value;
}

function version(value: unknown, nullable = false) {
  if (nullable && value === null) return null;
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1) {
    throw new FinanceError("expectedVersion must be a positive integer.", 400, "invalid_request");
  }
  return value;
}

function money(value: unknown, field: string, nullable = false) {
  if (nullable && (value === null || value === undefined || value === "")) return null;
  if (typeof value !== "string") throw new FinanceError(`${field} is required.`, 400, "invalid_money");
  try {
    const result = parseMoneyToMinor(value);
    if (result <= 0) throw new Error(`${field} must be greater than zero.`);
    return result;
  } catch (error) {
    throw new FinanceError(error instanceof Error ? error.message : `${field} is invalid.`, 400, "invalid_money");
  }
}

function date(value: unknown, field: string, nullable = false) {
  if (nullable && (value === null || value === undefined || value === "")) return null;
  if (typeof value !== "string") throw new FinanceError(`${field} is required.`, 400, "invalid_date");
  return assertCalendarDate(value);
}

function recurrence(body: UnknownRecord): IncomeRecurrence {
  const type = body.recurrenceType;
  let value: IncomeRecurrence;
  if (type === "weekly" || type === "biweekly") {
    value = { type: "weekly", intervalWeeks: type === "weekly" ? 1 : 2, weekday: Number(body.weekday) };
  } else if (type === "semimonthly") {
    value = { type, firstDay: Number(body.firstDay), secondDay: Number(body.secondDay) };
  } else if (type === "monthly") {
    value = { type, dayOfMonth: Number(body.dayOfMonth) };
  } else if (type === "one_time") {
    value = { type, date: date(body.oneTimeDate, "One-time date") as string };
  } else {
    throw new FinanceError("Income recurrence is invalid.", 400, "invalid_recurrence");
  }
  return validateIncomeRecurrence(value);
}

function incomeScheduleCommon(body: UnknownRecord) {
  const startDate = date(body.startDate, "Start date") as string;
  const endDate = date(body.endDate, "End date", true);
  if (endDate && endDate < startDate) throw new FinanceError("End date cannot precede start date.", 400, "invalid_date_range");
  const timeZone = text(body.timeZone, "Time zone", 100) as string;
  if (!isValidTimeZone(timeZone)) throw new FinanceError("Time zone is invalid.", 400, "invalid_time_zone");
  const scheduleRecurrence = recurrence(body);
  if (scheduleRecurrence.type === "one_time"
    && (scheduleRecurrence.date < startDate || (endDate !== null && scheduleRecurrence.date > endDate))) {
    throw new FinanceError("One-time income date must fall within the schedule dates.", 400, "invalid_date_range");
  }
  return {
    name: text(body.name, "Income source", 100) as string,
    expectedAmountMinor: money(body.expectedAmount, "Expected amount") as number,
    destinationAccountId: identifier(body.destinationAccountId, "destinationAccountId") as string,
    recurrence: scheduleRecurrence,
    startDate,
    endDate,
    notes: text(body.notes, "Notes", 500, true),
    timeZone,
  };
}

export function parseCreateIncomeSchedule(value: unknown): CreateIncomeScheduleInput {
  const body = record(value);
  return { operationId: identifier(body.operationId, "operationId") as string, ...incomeScheduleCommon(body) };
}

export function parseUpdateIncomeSchedule(value: unknown): UpdateIncomeScheduleInput {
  const body = record(value);
  return {
    ...incomeScheduleCommon(body),
    isActive: boolean(body.isActive, "isActive"),
    expectedVersion: version(body.expectedVersion) as number,
    effectiveDate: date(body.effectiveDate, "Effective date") as string,
  };
}

export function parseIncomeOccurrenceUpdate(value: unknown): UpdateIncomeOccurrenceInput {
  const body = record(value);
  if (!["override", "cancel", "restore"].includes(String(body.action))) {
    throw new FinanceError("Income occurrence action is invalid.", 400, "invalid_request");
  }
  return {
    operationId: identifier(body.operationId, "operationId") as string,
    action: body.action as UpdateIncomeOccurrenceInput["action"],
    expectedVersion: version(body.expectedVersion) as number,
    expectedDate: date(body.expectedDate, "Expected date", true),
    expectedAmountMinor: money(body.expectedAmount, "Expected amount", true),
    destinationAccountId: identifier(body.destinationAccountId, "destinationAccountId", true),
    note: text(body.note, "Note", 500, true),
  };
}

function receipt(body: UnknownRecord) {
  if (body.postToAccount !== undefined && typeof body.postToAccount !== "boolean") {
    throw new FinanceError("Choose whether to deposit the receipt.", 400, "invalid_request");
  }
  return {
    postToAccount: body.postToAccount,
    operationId: identifier(body.operationId, "operationId") as string,
    expectedOccurrenceVersion: version(body.expectedOccurrenceVersion) as number,
    actualAmountMinor: money(body.actualAmount, "Actual amount") as number,
    actualDate: date(body.actualDate, "Actual receipt date") as string,
    destinationAccountId: identifier(body.destinationAccountId, "destinationAccountId") as string,
    notes: text(body.notes, "Notes", 500, true),
  };
}

export function parseRecordIncomeReceipt(value: unknown): RecordIncomeReceiptInput {
  return receipt(record(value));
}

export function parseCorrectIncomeReceipt(value: unknown): CorrectIncomeReceiptInput {
  const body = record(value);
  return { ...receipt(body), previousReceiptId: identifier(body.previousReceiptId, "previousReceiptId") as string };
}

function planLine(value: unknown, index: number): PaycheckPlanLine {
  const body = record(value);
  if (!paycheckAllocationTypes.includes(body.type as PaycheckAllocationType)) {
    throw new FinanceError(`Plan line ${index + 1} has an invalid type.`, 400, "invalid_plan_line");
  }
  const type = body.type as PaycheckAllocationType;
  return {
    id: identifier(body.id, `lines[${index}].id`) as string,
    type,
    amountMinor: money(body.amount, `Line ${index + 1} amount`) as number,
    label: text(body.label, `Line ${index + 1} label`, 100) as string,
    bucketId: identifier(body.bucketId, `lines[${index}].bucketId`, true),
    destinationAccountId: identifier(body.destinationAccountId, `lines[${index}].destinationAccountId`, true),
    obligationOccurrenceId: identifier(body.obligationOccurrenceId, `lines[${index}].obligationOccurrenceId`, true),
    execution: executionForAllocationType(type),
  };
}

export function parseSavePaycheckPlan(value: unknown): SavePaycheckPlanInput {
  const body = record(value);
  if (body.sourceType !== "expected_income" && body.sourceType !== "received_income") {
    throw new FinanceError("Plan income source type is invalid.", 400, "invalid_request");
  }
  if (body.status !== "draft" && body.status !== "planned") {
    throw new FinanceError("A saved plan must be draft or planned.", 400, "invalid_request");
  }
  if (!Array.isArray(body.lines) || body.lines.length > 50) {
    throw new FinanceError("A paycheck plan may contain at most 50 lines.", 400, "invalid_request");
  }
  const lines = body.lines.map(planLine);
  if (new Set(lines.map((line) => line.id)).size !== lines.length) {
    throw new FinanceError("Plan line IDs must be unique.", 400, "invalid_plan_line");
  }
  return {
    operationId: identifier(body.operationId, "operationId") as string,
    sourceType: body.sourceType,
    incomeOccurrenceId: identifier(body.incomeOccurrenceId, "incomeOccurrenceId") as string,
    incomeReceiptId: identifier(body.incomeReceiptId, "incomeReceiptId", true),
    status: body.status,
    lines,
    notes: text(body.notes, "Notes", 500, true),
    expectedVersion: version(body.expectedVersion, true),
  };
}

export function parsePaycheckPlanTransition(value: unknown): TransitionPaycheckPlanInput {
  const body = record(value);
  if (!["mark_planned", "confirm", "cancel"].includes(String(body.action))) {
    throw new FinanceError("Plan action is invalid.", 400, "invalid_request");
  }
  return {
    operationId: identifier(body.operationId, "operationId") as string,
    action: body.action as TransitionPaycheckPlanInput["action"],
    expectedVersion: version(body.expectedVersion) as number,
  };
}

export function parsePlanningIdentifier(value: unknown, field: string) {
  return identifier(value, field) as string;
}

export function parsePlanningRange(url: string) {
  const params = new URL(url).searchParams;
  const asOfDate = date(params.get("asOf"), "asOf") as string;
  const dateFrom = date(params.get("from"), "from") as string;
  const dateTo = date(params.get("to"), "to") as string;
  const timeZone = text(params.get("timeZone"), "timeZone", 100) as string;
  if (!isValidTimeZone(timeZone)) throw new FinanceError("Time zone is invalid.", 400, "invalid_time_zone");
  if (dateFrom > dateTo) throw new FinanceError("Date range is invalid.", 400, "invalid_date_range");
  if (calendarDayDifference(dateFrom, dateTo) > maximumPlanningRangeDays) {
    throw new FinanceError(`Date range cannot exceed ${maximumPlanningRangeDays} days.`, 400, "invalid_date_range");
  }
  return { asOfDate, dateFrom, dateTo, timeZone };
}
