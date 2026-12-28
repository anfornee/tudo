import type { Firestore, DocumentData, DocumentSnapshot } from "@google-cloud/firestore";
import { FinanceError } from "./errors.ts";
import { nextState } from "./store.ts";
import { defaultCategories, saveEntry, type Category, type SpendingEntry } from "./spending.ts";
import { assertCalendarDate } from "./obligation-dates.ts";
import { assertMinorUnits } from "./money.ts";

function invalid(message: string): never {
  throw new FinanceError(message, 400, "invalid_spending");
}

function identifier(value: unknown) {
  if (typeof value !== "string" || /^__.*__$/.test(value) || !/^[a-zA-Z0-9_-]{1,128}$/.test(value)) invalid("Invalid reference.");
  return value;
}

function field(value: unknown, max: number) {
  if (typeof value !== "string" || value.length > max) invalid("Enter text up to " + max + " characters.");
  return value.trim();
}

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) invalid("Expected an object.");
  return Object.fromEntries(Object.entries(value));
}

export function parseCategories(value: unknown, previous: Category[]) {
  if (!Array.isArray(value) || value.length > 100) invalid("Use up to 100 categories.");
  const names = new Set<string>();
  const ids = new Set<string>();
  const categories = value.map(raw => {
    const item = object(raw);
    const id = identifier(item.id);
    const name = field(item.name, 48);
    const icon = field(item.icon, 12);
    const color = field(item.color, 7);
    const archived = item.archived;
    if (!name || name.toLowerCase() === "all categories" || !icon || !/^#[\da-f]{6}$/i.test(color) || typeof archived !== "boolean" ||
        names.has(name.toLowerCase()) || ids.has(id)) invalid("Use unique category names, icons and valid colors.");
    names.add(name.toLowerCase());
    ids.add(id);
    return { id, name, icon, color, archived };
  });
  if (previous.some(item => !ids.has(item.id)) || !categories.some(item => !item.archived)) {
    invalid("Archive categories instead of removing them and keep one active.");
  }
  return categories;
}

function catalog(data?: DocumentData) {
  if (!data) return { categories: defaultCategories, catalogVersion: 0 };
  if (!Number.isSafeInteger(data.version)) invalid("Invalid catalog version.");
  return { categories: parseCategories(data.categories, defaultCategories), catalogVersion: Number(data.version) };
}

export function parseSpendingDraft(value: unknown) {
  const item = object(value);
  if (item.kind !== "expense" && item.kind !== "refund") invalid("Choose expense or refund.");
  const tags = item.tags ?? [];
  if (!Array.isArray(tags) || tags.length > 12) invalid("Use up to 12 tags.");
  return {
    kind: item.kind,
    date: assertCalendarDate(field(item.date, 10)),
    category: identifier(item.category),
    description: field(item.description ?? "", 120),
    accountId: item.accountId ? identifier(item.accountId) : "",
    tags: tags.map(tag => field(tag, 32)).filter(Boolean),
    notes: field(item.notes ?? "", 500),
  } satisfies Omit<SpendingEntry, "minor" | "id">;
}

function storedEntry(doc: DocumentSnapshot) {
  const data = doc.data();
  if (!data || data.currency !== "USD" || !Number.isSafeInteger(data.version) || data.version < 1) invalid("Invalid spending record.");
  return { id: doc.id, ...parseSpendingDraft(data), minor: assertMinorUnits(data.minor, { positive: true }),
    version: Number(data.version), currency: "USD" as const,
    createdAt: data.createdAt.toDate().toISOString() as string, updatedAt: data.updatedAt.toDate().toISOString() as string };
}

export async function readSpending(db: Firestore, uid: string, from: string, to: string, limit: number) {
  assertCalendarDate(from);
  assertCalendarDate(to);
  if (Number(to.slice(0, 4)) - Number(from.slice(0, 4)) > 100) invalid("Choose a shorter date range.");
  if (from > to) invalid("Invalid spending range.");
  const root = db.collection("users").doc(uid);
  const [settings, rows] = await db.runTransaction(tx => Promise.all([
    tx.get(root.collection("financeSpendingSettings").doc("categories")),
    tx.get(root.collection("financeSpending").where("date", ">=", from).where("date", "<=", to)
      .orderBy("date", "desc").limit(limit + 1)),
  ]), { readOnly: true });
  const data = catalog(settings.data());
  const entries = rows.docs.slice(0, limit).map(storedEntry);
  if (entries.some(row => !data.categories.some(category => category.id === row.category))) invalid("Unknown spending category.");
  return { ...data, entries, truncated: rows.size > limit };
}

export async function mutateSpending(db: Firestore, uid: string, input: unknown) {
  const body = object(input);
  const root = db.collection("users").doc(uid);
  const settings = root.collection("financeSpendingSettings").doc("categories");
  const ref = root.collection("financeSpending").doc(identifier(body.id));
  const conflict = new FinanceError("This record changed. Reload Spending and try again.", 409, "stale_version");
  return db.runTransaction(async tx => {
    const [state, config] = await tx.getAll(root.collection("financeState").doc("current"), settings);
    const { categories, catalogVersion } = catalog(config.data());
    const now = new Date();
    if (body.action === "categories") {
      if (body.version !== catalogVersion) throw conflict;
      const updated = parseCategories(body.categories, categories);
      tx.set(settings, { categories: updated, version: catalogVersion + 1, updatedAt: now });
    } else {
      const existing = await tx.get(ref);
      const previous = existing.data();
      if (body.action === "create") {
        if (existing.exists) throw conflict;
      } else if (!previous || !Number.isSafeInteger(body.version) || previous.version !== body.version) {
        throw conflict;
      }
      if (body.action === "delete") {
        tx.delete(ref);
      } else {
        if (body.action !== "create" && body.action !== "edit") invalid("Unknown spending action.");
        const draft = parseSpendingDraft(body.draft);
        if (draft.accountId && draft.accountId !== previous?.accountId &&
            !(await tx.get(root.collection("financeAccounts").doc(draft.accountId))).exists) invalid("Unknown payment account.");
        let minor;
        try {
          const history = previous ? [storedEntry(existing)] : [];
          minor = saveEntry(history, categories, { ...draft, id: ref.id }, field(body.amount, 32))[0].minor;
        } catch (error) {
          invalid(error instanceof Error ? error.message : "Invalid amount.");
        }
        tx.set(ref, { ...draft, minor, currency: "USD", createdAt: previous?.createdAt ?? now, updatedAt: now,
          version: (previous?.version ?? 0) + 1 });
        if (!config.exists) tx.create(settings, { categories, version: 0, updatedAt: now });
      }
    }
    nextState(tx, state);
  });
}
