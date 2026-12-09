import { afterEach, describe, expect, it, vi } from "vitest";
import {
  readExecutiveReportHistory,
  sanitizeExecutiveReportHistoryForPolicy
} from "@/lib/executive-report-history";

const userId = "qa-history-synthetic";
const valid = {
  id: "valid",
  question: "Synthetic report",
  sql: "SELECT 1",
  markdown: "# Synthetic",
  generated_at: "2026-01-01T00:00:00.000Z",
  summary: {
    title: "Synthetic summary",
    paragraphs: ["Paragraph"],
    highlights: ["Highlight"],
    warnings: ["Warning"]
  }
};

function fixture(records: unknown[]) {
  return vi.spyOn(Storage.prototype, "getItem").mockImplementation(
    (key: string) => key === "ducklake:report-history:" + userId
      ? JSON.stringify(records)
      : null
  );
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("persisted executive report history validation", () => {
  it("rejects invalid dates and preserves valid dates in descending order", () => {
    const newest = { ...valid, id: "newest", generated_at: "2026-02-01T00:00:00.000Z" };
    fixture([valid, { ...valid, id: "bad", generated_at: "invalid-date" }, newest,
      { ...valid, id: "empty", generated_at: "" }]);
    expect(readExecutiveReportHistory(userId)).toEqual([newest, valid]);
  });

  it("rejects malformed text arrays including optional warnings", () => {
    const malformed = [
      { paragraphs: [42] }, { paragraphs: [null] }, { paragraphs: "text" },
      { highlights: [{}] }, { highlights: [false] }, { highlights: null },
      { warnings: [42] }, { warnings: "text" }, { warnings: null }
    ].map((change, index) => ({
      ...valid, id: "bad-" + index, summary: { ...valid.summary, ...change }
    }));
    const { warnings: _warnings, ...summaryWithoutWarnings } = valid.summary;
    const optional = { ...valid, id: "optional", summary: summaryWithoutWarnings };
    const empty = { ...valid, id: "empty-arrays",
      summary: { title: "Empty", paragraphs: [], highlights: [], warnings: [] } };
    fixture([...malformed, valid, optional, empty]);
    expect(readExecutiveReportHistory(userId)).toEqual([valid, optional, empty]);
  });

  it("preserves the record limit, per-user key and SQL visibility policy", () => {
    const records = Array.from({ length: 32 }, (_, index) => ({
      ...valid, id: "record-" + index,
      generated_at: new Date(Date.UTC(2026, 0, index + 1)).toISOString()
    }));
    const getItem = fixture([{ ...valid, id: "bad", generated_at: "not-a-date" }, ...records]);
    const result = readExecutiveReportHistory(userId);
    expect(result).toEqual([...records].reverse().slice(0, 30));
    expect(readExecutiveReportHistory("qa-different-synthetic-user")).toEqual([]);
    expect(getItem).toHaveBeenCalledWith("ducklake:report-history:" + userId);
    expect(sanitizeExecutiveReportHistoryForPolicy(result, { canViewSql: true })).toEqual(result);
    expect(sanitizeExecutiveReportHistoryForPolicy(result, { canViewSql: false }))
      .toEqual(result.map((record) => ({ ...record, sql: "" })));
    expect(result.every((record) => record.sql === "SELECT 1")).toBe(true);
  });
});
