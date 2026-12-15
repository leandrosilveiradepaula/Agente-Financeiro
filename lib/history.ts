import type { QueryHistoryItem } from "@/lib/types";

const MAX_HISTORY_ITEMS = 10;

export type QueryHistoryPeriod = "all" | "today" | "7" | "30";

function normalizeSearchText(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

// Today uses the user's local calendar day; 7 and 30 days are rolling windows.
export function filterQueryHistory(
  items: QueryHistoryItem[],
  query: string,
  period: QueryHistoryPeriod,
  now: Date = new Date()
): QueryHistoryItem[] {
  const search = normalizeSearchText(query.trim());
  const end = now.getTime();
  const start = period === "today"
    ? new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
    : end - Number(period) * 24 * 60 * 60 * 1000;

  return items.filter((item) => {
    if (search && ![item.pergunta, item.sql].some((text) =>
      normalizeSearchText(text).includes(search)
    )) return false;
    if (period === "all") return true;
    const date = Date.parse(item.created_at);
    return Number.isFinite(date) && date >= start && date <= end;
  });
}

function getHistoryStorageKey(userId?: string | null) {
  return userId ? `ducklake:query-history:${userId}` : null;
}

function isHistoryItem(value: unknown): value is QueryHistoryItem {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }

  const item = value as Record<string, unknown>;

  return (
    typeof item.id === "string" &&
    typeof item.pergunta === "string" &&
    typeof item.sql === "string" &&
    typeof item.agent_version === "string" &&
    typeof item.detected_intent === "string" &&
    typeof item.validation_status === "string" &&
    typeof item.created_at === "string" &&
    typeof item.executed_watson === "boolean"
  );
}

export function sanitizeQueryHistoryForPolicy(
  items: QueryHistoryItem[],
  options: { canViewSql: boolean }
) {
  if (options.canViewSql) return items;

  return items.map((item) => ({
    ...item,
    sql: ""
  }));
}

export function readQueryHistory(userId?: string | null): QueryHistoryItem[] {
  if (typeof window === "undefined") {
    return [];
  }

  const storageKey = getHistoryStorageKey(userId);
  if (!storageKey) return [];

  try {
    const raw = window.localStorage.getItem(storageKey);

    if (!raw) {
      return [];
    }

    const parsed = JSON.parse(raw);

    return Array.isArray(parsed) ? parsed.filter(isHistoryItem) : [];
  } catch {
    return [];
  }
}

export function writeQueryHistory(items: QueryHistoryItem[], userId?: string | null) {
  if (typeof window === "undefined") {
    return;
  }

  const storageKey = getHistoryStorageKey(userId);
  if (!storageKey) return;

  window.localStorage.setItem(
    storageKey,
    JSON.stringify(items.slice(0, MAX_HISTORY_ITEMS))
  );
}

export function upsertQueryHistory(
  currentItems: QueryHistoryItem[],
  nextItem: QueryHistoryItem
): QueryHistoryItem[] {
  const deduped = currentItems.filter(
    (item) =>
      item.pergunta.trim().toLowerCase() !== nextItem.pergunta.trim().toLowerCase() ||
      item.sql.trim() !== nextItem.sql.trim()
  );

  return [nextItem, ...deduped].slice(0, MAX_HISTORY_ITEMS);
}

export function recordExecutiveSummaryInQueryHistory(
  items: QueryHistoryItem[],
  { question, sql, userId }: { question: string; sql: string; userId: string }
): QueryHistoryItem[] {
  const normalizedQuestion = question.trim().toLowerCase();
  const normalizedSql = sql.trim();
  const generatedAt = new Date().toISOString();
  let changed = false;

  const nextItems = items.map((item) => {
    if (
      item.hasExecutiveSummary ||
      item.pergunta.trim().toLowerCase() !== normalizedQuestion ||
      item.sql.trim() !== normalizedSql
    ) {
      return item;
    }

    changed = true;
    return {
      ...item,
      hasExecutiveSummary: true,
      executiveSummaryGeneratedAt: generatedAt
    };
  });

  if (changed) {
    writeQueryHistory(nextItems, userId);
  }

  return nextItems;
}
