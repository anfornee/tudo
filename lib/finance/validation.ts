import {
  bucketAvailabilityClasses,
  bucketPurposes,
  financeAccountTypes,
  type AdjustBucketInput,
  type CreateAccountInput,
  type CreateBucketInput,
  type FinanceAccountType,
  type MoveBucketAllocationInput,
  type ReconcileAccountInput,
  type UpdateAccountInput,
  type UpdateBucketInput,
} from "./types.ts";
import { parseMoneyToMinor } from "./money.ts";
import { FinanceError } from "./errors.ts";

type UnknownRecord = Record<string, unknown>;

const identifierPattern = /^[A-Za-z0-9_-]{1,128}$/;
const datePattern = /^\d{4}-\d{2}-\d{2}$/;

function record(value: unknown): UnknownRecord {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new FinanceError("Invalid request body.", 400, "invalid_request");
  }
  return value as UnknownRecord;
}

function string(value: unknown, field: string, maximum: number, options: { nullable?: boolean } = {}) {
  if (options.nullable && (value === null || value === undefined || value === "")) return null;
  if (typeof value !== "string") throw new FinanceError(`${field} is required.`, 400, "invalid_request");
  const result = value.trim();
  if (!result || result.length > maximum) {
    throw new FinanceError(`${field} must be between 1 and ${maximum} characters.`, 400, "invalid_request");
  }
  return result;
}

function identifier(value: unknown, field: string) {
  if (typeof value !== "string" || !identifierPattern.test(value)) {
    throw new FinanceError(`${field} is invalid.`, 400, "invalid_request");
  }
  return value;
}

function version(value: unknown, field = "expectedVersion") {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1) {
    throw new FinanceError(`${field} must be a positive integer.`, 400, "invalid_request");
  }
  return value;
}

function boolean(value: unknown, field: string) {
  if (typeof value !== "boolean") throw new FinanceError(`${field} must be a boolean.`, 400, "invalid_request");
  return value;
}

function enumValue<const T extends readonly string[]>(value: unknown, values: T, field: string): T[number] {
  if (typeof value !== "string" || !values.includes(value)) {
    throw new FinanceError(`${field} is invalid.`, 400, "invalid_request");
  }
  return value as T[number];
}

function money(value: unknown, field: string, options: { positive?: boolean; nonNegative?: boolean } = {}) {
  if (typeof value !== "string") throw new FinanceError(`${field} is required.`, 400, "invalid_request");
  let parsed: number;
  try {
    parsed = parseMoneyToMinor(value);
  } catch (error) {
    throw new FinanceError(error instanceof Error ? error.message : `${field} is invalid.`, 400, "invalid_money");
  }
  if (options.positive && parsed <= 0) throw new FinanceError(`${field} must be greater than zero.`, 400, "invalid_money");
  if (options.nonNegative && parsed < 0) throw new FinanceError(`${field} cannot be negative.`, 400, "invalid_money");
  return parsed;
}

function optionalMoney(value: unknown, field: string) {
  if (value === null || value === undefined || value === "") return null;
  return money(value, field, { nonNegative: true });
}

function optionalDate(value: unknown, field: string) {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value !== "string" || !datePattern.test(value)) {
    throw new FinanceError(`${field} must use YYYY-MM-DD.`, 400, "invalid_request");
  }
  const [year, month, day] = value.split("-").map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  if (parsed.getUTCFullYear() !== year || parsed.getUTCMonth() !== month - 1 || parsed.getUTCDate() !== day) {
    throw new FinanceError(`${field} must be a valid calendar date.`, 400, "invalid_request");
  }
  return value;
}

export function parseCreateAccount(value: unknown): CreateAccountInput {
  const body = record(value);
  return {
    operationId: identifier(body.operationId, "operationId"),
    name: string(body.name, "Account name", 100) as string,
    type: enumValue(body.type, financeAccountTypes, "Account type") as FinanceAccountType,
    openingBalanceMinor: money(body.openingBalance, "Opening balance"),
  };
}

export function parseUpdateAccount(value: unknown): UpdateAccountInput {
  const body = record(value);
  return {
    name: string(body.name, "Account name", 100) as string,
    type: enumValue(body.type, financeAccountTypes, "Account type"),
    isArchived: boolean(body.isArchived, "isArchived"),
    expectedVersion: version(body.expectedVersion),
  };
}

export function parseReconciliation(value: unknown): ReconcileAccountInput {
  const body = record(value);
  return {
    operationId: identifier(body.operationId, "operationId"),
    reconciledBalanceMinor: money(body.balance, "Observed balance"),
    note: string(body.note, "Note", 500, { nullable: true }),
    expectedVersion: version(body.expectedVersion),
  };
}

export function parseCreateBucket(value: unknown): CreateBucketInput {
  const body = record(value);
  return {
    operationId: identifier(body.operationId, "operationId"),
    accountId: identifier(body.accountId, "accountId"),
    name: string(body.name, "Bucket name", 100) as string,
    purpose: enumValue(body.purpose, bucketPurposes, "Bucket purpose"),
    availabilityClass: enumValue(body.availabilityClass, bucketAvailabilityClasses, "Availability class"),
    targetAmountMinor: optionalMoney(body.targetAmount, "Target amount"),
    targetDate: optionalDate(body.targetDate, "Target date"),
  };
}

export function parseUpdateBucket(value: unknown): UpdateBucketInput {
  const body = record(value);
  return {
    name: string(body.name, "Bucket name", 100) as string,
    purpose: enumValue(body.purpose, bucketPurposes, "Bucket purpose"),
    availabilityClass: enumValue(body.availabilityClass, bucketAvailabilityClasses, "Availability class"),
    targetAmountMinor: optionalMoney(body.targetAmount, "Target amount"),
    targetDate: optionalDate(body.targetDate, "Target date"),
    isArchived: boolean(body.isArchived, "isArchived"),
    expectedVersion: version(body.expectedVersion),
  };
}

export function parseAdjustBucket(value: unknown): AdjustBucketInput {
  const body = record(value);
  return {
    operationId: identifier(body.operationId, "operationId"),
    bucketId: identifier(body.bucketId, "bucketId"),
    direction: enumValue(body.direction, ["allocate", "release"] as const, "direction"),
    amountMinor: money(body.amount, "Amount", { positive: true }),
    note: string(body.note, "Note", 500, { nullable: true }),
    expectedBucketVersion: version(body.expectedBucketVersion, "expectedBucketVersion"),
    expectedAccountVersion: version(body.expectedAccountVersion, "expectedAccountVersion"),
  };
}

export function parseMoveBucket(value: unknown): MoveBucketAllocationInput {
  const body = record(value);
  return {
    operationId: identifier(body.operationId, "operationId"),
    sourceBucketId: identifier(body.sourceBucketId, "sourceBucketId"),
    destinationBucketId: identifier(body.destinationBucketId, "destinationBucketId"),
    amountMinor: money(body.amount, "Amount", { positive: true }),
    note: string(body.note, "Note", 500, { nullable: true }),
    expectedSourceVersion: version(body.expectedSourceVersion, "expectedSourceVersion"),
    expectedDestinationVersion: version(body.expectedDestinationVersion, "expectedDestinationVersion"),
    expectedAccountVersion: version(body.expectedAccountVersion, "expectedAccountVersion"),
  };
}

export function parseIdentifier(value: unknown, field: string) {
  return identifier(value, field);
}

export function parseHistoryLimit(value: string | null) {
  if (value === null) return 50;
  const result = Number(value);
  if (!Number.isInteger(result) || result < 1 || result > 100) {
    throw new FinanceError("limit must be an integer from 1 through 100.", 400, "invalid_request");
  }
  return result;
}
