import { beforeEach, describe, expect, it } from "vitest";
import {
  readQueryHistory,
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

  it("ignores entries with malformed query IDs without hiding valid history", () => {
    const valid = makeItem({ id: "valid", query_id: "query-1" });
    const withoutQueryId = makeItem({ id: "without-query-id" });
    window.localStorage.setItem(
      `ducklake:query-history:${userId}`,
      JSON.stringify([
        { ...valid, id: "object", query_id: { id: "query-1" } },
        valid,
        { ...valid, id: "array", query_id: ["query-1"] },
        withoutQueryId
      ])
    );

    expect(readQueryHistory(userId)).toEqual([valid, withoutQueryId]);
  });

  it("ignores legacy global history even when it is valid", () => {
    const item = makeItem();
    window.localStorage.setItem("ducklake-sql-agent-history", JSON.stringify([item]));

    expect(readQueryHistory(userId)).toEqual([]);
  });
});
