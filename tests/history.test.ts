import { beforeEach, describe, expect, it } from "vitest";
import {
  filterQueryHistory,
  readQueryHistory,
  sanitizeQueryHistoryForPolicy,
  recordExecutiveSummaryInQueryHistory,
  upsertQueryHistory,
  writeQueryHistory
} from "@/lib/history";
import type { QueryHistoryItem } from "@/lib/types";

function makeItem(overrides: Partial<QueryHistoryItem> = {}): QueryHistoryItem {
  return {
    id: crypto.randomUUID(),
    pergunta: "Pergunta de teste",
    sql: "SELECT * FROM dev_lakehouse.main_gold.resultado LIMIT 10",
    agent_version: "v2.0.6.2-benchmark-30-30-stable",
    detected_intent: "teste",
    validation_status: "aprovado",
    created_at: new Date().toISOString(),
    executed_watson: false,
    ...overrides
  };
}

describe("query history helpers", () => {
  const userId = "user-1";

  beforeEach(() => {
    window.localStorage.clear();
  });

  it("returns an empty list when storage is empty", () => {
    expect(readQueryHistory()).toEqual([]);
  });

  it("writes and reads valid history items", () => {
    const item = makeItem();

    writeQueryHistory([item], userId);

    expect(readQueryHistory(userId)).toEqual([item]);
  });

  it("persists an executive summary marker only in the current user's history", () => {
    const matching = makeItem({ pergunta: " Receita " });
    const unrelated = makeItem({ pergunta: "Custos" });
    const items = [matching, unrelated];
    writeQueryHistory(items, userId);
    writeQueryHistory([matching], "user-2");

    const updated = recordExecutiveSummaryInQueryHistory(items, {
      question: "receita",
      sql: matching.sql,
      userId
    });

    expect(updated[0]).toMatchObject({
      hasExecutiveSummary: true,
      executiveSummaryGeneratedAt: expect.any(String)
    });
    expect(readQueryHistory(userId)).toEqual([updated[0], unrelated]);
    expect(readQueryHistory("user-2")).toEqual([matching]);
  });

  it("deduplicates by question and SQL", () => {
    const first = makeItem({ id: "first" });
    const second = makeItem({ id: "second", executed_watson: true, query_id: "q1" });

    expect(upsertQueryHistory([first], second)).toEqual([second]);
  });

  it("keeps at most 10 items", () => {
    const items = Array.from({ length: 12 }, (_, index) =>
      makeItem({
        id: `item-${index}`,
        pergunta: `Pergunta ${index}`,
        sql: `SELECT * FROM dev_lakehouse.main_gold.resultado_${index} LIMIT 10`
      })
    );

    expect(upsertQueryHistory(items, makeItem({ id: "new" }))).toHaveLength(10);
  });

  it("ignores malformed stored data", () => {
    window.localStorage.setItem("ducklake-sql-agent-history", JSON.stringify([{ id: 1 }]));

    expect(readQueryHistory()).toEqual([]);
  });

  it("ignores legacy global history even when it is valid", () => {
    const item = makeItem();
    window.localStorage.setItem("ducklake-sql-agent-history", JSON.stringify([item]));

    expect(readQueryHistory(userId)).toEqual([]);
  });
});

describe("filterQueryHistory", () => {
  const now = new Date(2026, 5, 15, 12, 0, 0);
  const day = 24 * 60 * 60 * 1000;
  const items = [
    makeItem({ id: "today", pergunta: "Receita líquida", sql: "SELECT região", created_at: new Date(2026, 5, 15, 0, 0).toISOString() }),
    makeItem({ id: "seven", pergunta: "Custos", sql: "SELECT DESPESAS", created_at: new Date(now.getTime() - 7 * day).toISOString() }),
    makeItem({ id: "older", pergunta: "Receita antiga", sql: "SELECT valor", created_at: new Date(now.getTime() - 30 * day).toISOString() }),
    makeItem({ id: "too-old", created_at: new Date(now.getTime() - 30 * day - 1).toISOString() }),
    makeItem({ id: "invalid", created_at: "invalid" }),
    makeItem({ id: "future", created_at: new Date(now.getTime() + 1).toISOString() })
  ];
  const ids = (result: QueryHistoryItem[]) => result.map((item) => item.id);

  it("matches substrings in question or SQL regardless of case and accents", () => {
    expect(ids(filterQueryHistory(items, "  LIQUIDA  ", "all", now))).toEqual(["today"]);
    expect(ids(filterQueryHistory(items, "REGIÃO", "all", now))).toEqual(["today"]);
    expect(ids(filterQueryHistory(items, "despEs", "all", now))).toEqual(["seven"]);
    expect(filterQueryHistory(items, "inexistente", "all", now)).toEqual([]);
    expect(filterQueryHistory(items, "  ", "all", now)).toEqual(items);
  });

  it("uses local today and inclusive rolling boundaries, excluding invalid and future dates", () => {
    expect(ids(filterQueryHistory(items, "", "today", now))).toEqual(["today"]);
    expect(ids(filterQueryHistory(items, "", "7", now))).toEqual(["today", "seven"]);
    expect(ids(filterQueryHistory(items, "", "30", now))).toEqual(["today", "seven", "older"]);
    expect(filterQueryHistory(items, "", "all", now)).toEqual(items);
    expect(ids(filterQueryHistory(items, "receita", "7", now))).toEqual(["today"]);
  });

  it("treats today as the local calendar day rather than the last 24 hours", () => {
    const yesterday = makeItem({ created_at: new Date(2026, 5, 14, 23, 59, 59).toISOString() });
    expect(filterQueryHistory([yesterday], "", "today", now)).toEqual([]);
    expect(filterQueryHistory([yesterday], "", "7", now)).toEqual([yesterday]);
  });

  it("filters existing stored items without modifying storage or exposing sanitized SQL", () => {
    const item = items[0];
    const key = "ducklake:query-history:filter-user";
    const saved = JSON.stringify([item]);
    window.localStorage.setItem(key, saved);
    const loaded = readQueryHistory("filter-user");
    expect(filterQueryHistory(loaded, "regiao", "all", now)).toEqual([item]);
    expect(filterQueryHistory(sanitizeQueryHistoryForPolicy(loaded, { canViewSql: false }), "regiao", "all", now)).toEqual([]);
    expect(window.localStorage.getItem(key)).toBe(saved);
  });
});
