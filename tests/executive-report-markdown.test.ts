import { describe, expect, it } from "vitest";
import { buildExecutiveReportMarkdown } from "@/lib/executive-report-markdown";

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
