import { describe, expect, it } from "vitest";
import {
  buildExecutiveReportMarkdown,
  createExecutiveReportMarkdownFilename,
  sanitizeReportFilenamePart
} from "@/lib/executive-report-markdown";

const base = {
  question: "Receita?",
  metadata: {},
  executiveSummary: { title: "Resumo", paragraphs: ["Análise"], highlights: [] }
};

describe("buildExecutiveReportMarkdown SQL fence", () => {
  it("keeps a multiline SQL literal with backtick fences inside the code block", () => {
    const sql = "SELECT 'primeira linha\n```\nsegunda linha\n````\nfim' AS texto";
    const report = buildExecutiveReportMarkdown({ ...base, sql });

    expect(report).toContain(`## SQL\n\`\`\`\`\`sql\n${sql}\n\`\`\`\`\`\n\n## Observação`);
  });

  it("retains the standard fence for normal and empty SQL", () => {
    expect(buildExecutiveReportMarkdown({ ...base, sql: "SELECT 1" }))
      .toContain("## SQL\n```sql\nSELECT 1\n```\n");
    expect(buildExecutiveReportMarkdown({ ...base, sql: "" }))
      .toContain("## SQL\n```sql\n-- SQL não informada\n```\n");
  });

  it("omits the SQL section when disabled even if SQL contains backticks", () => {
    const report = buildExecutiveReportMarkdown({ ...base, sql: "SELECT '```'", includeSql: false });
    expect(report).not.toContain("## SQL");
    expect(report).not.toContain("SELECT '```'");
    expect(report).toContain("## Observação");
  });
});

describe("buildExecutiveReportMarkdown result completeness", () => {
  it("warns when the reported total exceeds the loaded rows", () => {
    const report = buildExecutiveReportMarkdown({
      ...base, sql: "SELECT 1", metadata: { row_count: 33 },
      completeness: { loadedRows: 1, rowCount: 33 }
    });

    expect(report).toContain("Linhas: 33");
    expect(report).toContain("Resultado parcial: 1 de 33 linhas informadas foram carregadas.");
    expect(report).not.toContain("Resultado completo disponível");
  });

  it("warns when truncation is signaled without a larger count", () => {
    const report = buildExecutiveReportMarkdown({
      ...base, sql: "", completeness: { loadedRows: 1, rowCount: 1, truncated: true }
    });
    expect(report).toContain("sinalizado como truncado");
    expect(report).toContain("Total de linhas carregadas: 1");
  });

  it("does not claim completeness or invent a warning when data is complete or unknown", () => {
    for (const completeness of [undefined, { loadedRows: 1, rowCount: 1 }]) {
      const report = buildExecutiveReportMarkdown({ ...base, sql: "", completeness });
      expect(report).toContain("Os dados carregados estão disponíveis na tabela da interface.");
      expect(report).not.toContain("Resultado completo disponível");
      expect(report).not.toContain("Resultado parcial");
      expect(report).not.toContain("sinalizado como truncado");
    }
  });
});

describe("executive report Markdown filename", () => {
  const date = new Date(2025, 0, 2, 3, 4);

  it("retains ordinary query IDs and the fallback for empty IDs", () => {
    expect(createExecutiveReportMarkdownFilename(" Consulta Á-42 ", date))
      .toBe("agente-sql-ducklake-relatorio-2025-01-02-03-04-consulta-a-42.md");
    expect(createExecutiveReportMarkdownFilename("!!!", date))
      .toBe("agente-sql-ducklake-relatorio-2025-01-02-03-04-sem-query-id.md");
  });

  it("bounds long query IDs after normalization without leaving a trailing separator", () => {
    const queryId = `${"a".repeat(127)} ${"é".repeat(300)}`;
    const part = sanitizeReportFilenamePart(queryId);
    const filename = createExecutiveReportMarkdownFilename(queryId, date);

    expect(part).toBe("a".repeat(127));
    expect(filename).toBe(`agente-sql-ducklake-relatorio-2025-01-02-03-04-${part}.md`);
    expect(new TextEncoder().encode(filename).length).toBeLessThanOrEqual(255);
    expect(sanitizeReportFilenamePart("x".repeat(500))).toBe("x".repeat(128));
  });
});
