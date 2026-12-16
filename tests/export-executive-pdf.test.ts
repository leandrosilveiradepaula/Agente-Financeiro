import { beforeEach, describe, expect, it, vi } from "vitest";
import { exportExecutivePdf } from "@/lib/exportExecutivePdf";
import { formatCellValue } from "@/lib/number-formatting";

const mocks = vi.hoisted(() => ({
  autoTable: vi.fn(),
  save: vi.fn(),
  texts: [] as Array<{ text: string | string[]; y: number; page: number }>,
  cards: [] as Array<{ y: number; height: number; page: number }>
}));

vi.mock("jspdf-autotable", () => ({
  default: mocks.autoTable
}));

vi.mock("jspdf", () => ({
  default: class MockJsPdf {
    internal = {
      pageSize: {
        getWidth: () => 210,
        getHeight: () => 297
      }
    };

    setFillColor = vi.fn();
    rect = vi.fn();
    setTextColor = vi.fn();
    setFont = vi.fn();
    setFontSize = vi.fn();
    page = 1;
    text = vi.fn((text: string | string[], _x: number, y: number) => {
      mocks.texts.push({ text, y, page: this.page });
    });
    setDrawColor = vi.fn();
    setLineWidth = vi.fn();
    line = vi.fn();
    splitTextToSize = (text: string) => text.split("\n");
    roundedRect = vi.fn((_x: number, y: number, _width: number, height: number) => {
      mocks.cards.push({ y, height, page: this.page });
    });
    addPage = vi.fn(() => { this.page += 1; });
    getNumberOfPages = () => this.page;
    setPage = vi.fn((page: number) => { this.page = page; });
    save = mocks.save;
  }
}));

describe("exportExecutivePdf", () => {
  beforeEach(() => {
    mocks.autoTable.mockClear();
    mocks.save.mockClear();
    mocks.texts.length = 0;
    mocks.cards.length = 0;
  });

  it.each([
    { rowCount: 30, truncated: false, warning: "Resultado parcial: 1 de 30 linhas informadas foram carregadas." },
    { rowCount: 1, truncated: true, warning: "O retorno foi sinalizado como truncado. Total de linhas carregadas: 1." }
  ])("warns in the PDF when the result is incomplete", ({ rowCount, truncated, warning }) => {
    exportExecutivePdf({
      question: "Pergunta", sql: "", columns: ["valor"], data: [{ valor: 42 }],
      metadata: { row_count: rowCount }, truncated,
      executiveSummary: { title: "Resumo", paragraphs: [], highlights: [], warnings: ["Outro alerta"] }
    });

    const rendered = mocks.texts.flatMap((entry) => entry.text);
    expect(rendered).toContain("Outro alerta");
    expect(rendered.some((text) => text.includes(warning))).toBe(true);
  });

  it("does not invent an incomplete-result warning for complete or unknown results", () => {
    for (const metadata of [{ row_count: 1 }, {}]) {
      mocks.texts.length = 0;
      exportExecutivePdf({
        question: "Pergunta", sql: "", columns: ["valor"], data: [{ valor: 42 }], metadata,
        executiveSummary: { title: "Resumo", paragraphs: [], highlights: [] }
      });
      const rendered = mocks.texts.flatMap((entry) => entry.text).join(" ");
      expect(rendered).not.toContain("Resultado parcial");
      expect(rendered).not.toContain("sinalizado como truncado");
    }
  });

  it("does not claim that a partial result is complete when the PDF table is limited", () => {
    exportExecutivePdf({
      question: "Pergunta", sql: "", columns: ["valor"], data: [{ valor: 1 }, { valor: 2 }],
      metadata: { row_count: 30 },
      executiveSummary: { title: "Resumo", paragraphs: [], highlights: [] },
      settings: { pdfMaxRows: 1, pdfMaxColumns: 8, pdfIncludeSql: false, pdfMaxSqlLines: 20 }
    });
    const rendered = mocks.texts.flatMap((entry) => entry.text).join(" ");
    expect(rendered).toContain("Resultado parcial: 2 de 30");
    expect(rendered).toContain("Os dados carregados permanecem disponíveis");
    expect(rendered).not.toContain("O resultado completo permanece disponível");
  });

  it.each(["question", "paragraph"] as const)("paginates a long %s without losing lines", (field) => {
    const lines = Array.from({ length: 100 }, (_, index) => `linha longa ${index}`);
    exportExecutivePdf({
      question: field === "question" ? lines.join("\n") : "Pergunta",
      sql: "",
      columns: [],
      data: [],
      metadata: {},
      executiveSummary: {
        title: "Resumo executivo",
        paragraphs: field === "paragraph" ? [lines.join("\n")] : [],
        highlights: []
      },
      settings: { pdfMaxRows: 10, pdfMaxColumns: 8, pdfIncludeSql: false, pdfMaxSqlLines: 20 }
    });

    const rendered = mocks.texts.filter((entry) => typeof entry.text === "string" && entry.text.startsWith("linha longa "));
    expect(rendered.map((entry) => entry.text)).toEqual(lines);
    expect(new Set(rendered.map((entry) => entry.page)).size).toBeGreaterThan(1);
    expect(rendered.every((entry) => entry.y >= 22 && entry.y <= 277)).toBe(true);
    const lastLine = rendered[rendered.length - 1];
    const nextTitle = mocks.texts.find((entry) => entry.text === (field === "question" ? "Resumo executivo" : "Tabela resumida"));
    expect(nextTitle).toBeDefined();
    expect(nextTitle!.page > lastLine.page || (nextTitle!.page === lastLine.page && nextTitle!.y > lastLine.y)).toBe(true);
  });

  it.each(["highlights", "warnings"] as const)("paginates a long %s card without losing lines or covering the footer", (field) => {
    const lines = Array.from({ length: 120 }, (_, index) => `linha ${index}`);
    exportExecutivePdf({
      question: "Pergunta",
      sql: "",
      columns: [],
      data: [],
      metadata: {},
      executiveSummary: {
        title: "Resumo executivo",
        paragraphs: [],
        highlights: field === "highlights" ? [lines.join("\n")] : [],
        warnings: field === "warnings" ? [lines.join("\n")] : []
      },
      settings: { pdfMaxRows: 10, pdfMaxColumns: 8, pdfIncludeSql: false, pdfMaxSqlLines: 20 }
    });

    const cardTexts = mocks.texts.filter((entry) => Array.isArray(entry.text));
    expect(cardTexts.flatMap((entry) => entry.text)).toEqual(
      field === "highlights" ? [`1. ${lines[0]}`, ...lines.slice(1)] : lines
    );
    expect(new Set(cardTexts.map((entry) => entry.page)).size).toBeGreaterThan(1);
    expect(mocks.cards).toHaveLength(cardTexts.length);
    expect(mocks.cards.every((card) => card.y >= 22 && card.y + card.height <= 277)).toBe(true);
    const lastCard = mocks.cards[mocks.cards.length - 1];
    const tableTitle = mocks.texts.find((entry) => entry.text === "Tabela resumida")!;
    expect(tableTitle.page > lastCard.page ||
      (tableTitle.page === lastCard.page && tableTitle.y > lastCard.y + lastCard.height)).toBe(true);
  });

  it("retains distinct case-sensitive priority fields and values within the PDF column limit", () => {
    exportExecutivePdf({
      question: "Pergunta",
      sql: "",
      columns: ["MARCA", "marca", "setor"],
      data: [{ MARCA: "Alfa", marca: "Beta", setor: "Vendas" }],
      metadata: {},
      executiveSummary: { title: "Resumo executivo", paragraphs: [], highlights: [] },
      settings: { pdfMaxRows: 10, pdfMaxColumns: 2, pdfIncludeSql: false, pdfMaxSqlLines: 20 }
    });

    expect(mocks.autoTable.mock.calls[1][1].head).toEqual([["MARCA", "marca"]]);
    expect(mocks.autoTable.mock.calls[1][1].body).toEqual([["Alfa", "Beta"]]);
  });

  it("renders sparse prototype-named columns as empty while preserving actual row values", () => {
    const data = [
      JSON.parse('{"valor":1}'),
      JSON.parse('{"toString":"texto","constructor":0,"__proto__":false,"valor":null}')
    ];
    exportExecutivePdf({
      question: "Pergunta",
      sql: "",
      columns: ["toString", "constructor", "__proto__", "valor"],
      data,
      metadata: {},
      executiveSummary: { title: "Resumo executivo", paragraphs: [], highlights: [] }
    });

    expect(mocks.autoTable.mock.calls[1][1].body).toEqual([
      ["", "", "", "1"],
      ["texto", "0", "false", ""]
    ]);
  });

  it("preserves explicit percentages while formatting numeric ratios in the PDF table", () => {
    exportExecutivePdf({
      question: "Pergunta",
      sql: "",
      columns: ["variancia_perc"],
      data: [
        { variancia_perc: "0,50%" },
        { variancia_perc: "-1%" },
        { variancia_perc: "(0,50%)" },
        { variancia_perc: 0.5 }
      ],
      metadata: {},
      executiveSummary: {
        title: "Resumo executivo",
        paragraphs: [],
        highlights: []
      }
    });

    expect(mocks.autoTable.mock.calls[1][1].body).toEqual([
      ["0,50%"],
      ["-1,00%"],
      ["-0,50%"],
      ["50,00%"]
    ]);
  });

  it("preserves unmarked percentage strings instead of interpreting them as ratios", () => {
    const column = "variancia_perc";
    const values = ["0,5", "0.5", "1", "-0,25", 0.5, "0,50%"];
    exportExecutivePdf({
      question: "Pergunta",
      sql: "",
      columns: [column],
      data: values.map((value) => ({ [column]: value })),
      metadata: {},
      executiveSummary: { title: "Resumo executivo", paragraphs: [], highlights: [] }
    });

    const body = mocks.autoTable.mock.calls[1][1].body;
    expect(body).toEqual([["0,5"], ["0.5"], ["1"], ["-0,25"], ["50,00%"], ["0,50%"]]);
    expect(body).toEqual(values.map((value) => [formatCellValue(column, value)]));
  });

  it("preserves explicit currency amounts in percentage columns", () => {
    exportExecutivePdf({
      question: "Pergunta",
      sql: "",
      columns: ["variancia_perc"],
      data: [
        { variancia_perc: "R$ 50,00" },
        { variancia_perc: "-R$ 0,50" },
        { variancia_perc: "(R$ 1.234,56)" },
        { variancia_perc: "0,50%" },
        { variancia_perc: 0.5 }
      ],
      metadata: {},
      executiveSummary: { title: "Resumo executivo", paragraphs: [], highlights: [] }
    });

    expect(mocks.autoTable.mock.calls[1][1].body).toEqual([
      ["R$ 50,00"],
      ["-R$ 0,50"],
      ["(R$ 1.234,56)"],
      ["0,50%"],
      ["50,00%"]
    ]);
  });

  it("preserves financial units in ranking columns instead of presenting them as positions", () => {
    exportExecutivePdf({
      question: "Pergunta",
      sql: "",
      columns: ["ranking_geral"],
      data: [
        { ranking_geral: "R$ 1,00" },
        { ranking_geral: "(R$ 2,00)" },
        { ranking_geral: "1%" },
        { ranking_geral: "(2%)" },
        { ranking_geral: "3" },
        { ranking_geral: 4 },
        { ranking_geral: null }
      ],
      metadata: {},
      executiveSummary: { title: "Resumo executivo", paragraphs: [], highlights: [] }
    });

    expect(mocks.autoTable.mock.calls[1][1].body).toEqual([
      ["R$ 1,00"],
      ["(R$ 2,00)"],
      ["1%"],
      ["(2%)"],
      ["3"],
      ["4"],
      [""]
    ]);
  });

  it("preserves invalid fractional ranking values instead of rounding them into positions", () => {
    exportExecutivePdf({
      question: "Pergunta",
      sql: "",
      columns: ["ranking_geral"],
      data: [
        { ranking_geral: 0.6 },
        { ranking_geral: 1.234 },
        { ranking_geral: "0,60" },
        { ranking_geral: 1 },
        { ranking_geral: "2" }
      ],
      metadata: {},
      executiveSummary: { title: "Resumo executivo", paragraphs: [], highlights: [] }
    });

    expect(mocks.autoTable.mock.calls[1][1].body).toEqual([
      ["0.6"], ["1.234"], ["0,60"], ["1"], ["2"]
    ]);
  });

  it.each(["rank_valor_rs", "posição_por_valor_rs", "classificação_valor_rs", "RANK-VALOR-RS", "rank_perc_rol"])(
    "formats the position alias %s as a ranking in the PDF",
    (column) => {
      exportExecutivePdf({
        question: "Pergunta",
        sql: "",
        columns: [column],
        data: [1, 2, 0.1234, "0,60", "R$ 1,00", "1%", null].map((value) => ({ [column]: value })),
        metadata: {},
        executiveSummary: { title: "Resumo executivo", paragraphs: [], highlights: [] }
      });

      expect(mocks.autoTable.mock.calls[1][1].body).toEqual([
        ["1"], ["2"], ["0.1234"], ["0,60"], ["R$ 1,00"], ["1%"], [""]
      ]);
    }
  );

  it("does not mistake embedded position words for ranking columns in the PDF", () => {
    exportExecutivePdf({
      question: "Pergunta",
      sql: "",
      columns: ["composicao_perc", "valor_rs"],
      data: [{ composicao_perc: 0.5, valor_rs: 1 }],
      metadata: {},
      executiveSummary: { title: "Resumo executivo", paragraphs: [], highlights: [] }
    });

    expect(mocks.autoTable.mock.calls[1][1].body[0][0]).toBe("50,00%");
    expect(mocks.autoTable.mock.calls[1][1].body[0][1]).toMatch(/R\$\s*1,00/);
  });

  it("does not turn explicit percentages in monetary columns into currency", () => {
    exportExecutivePdf({
      question: "Pergunta",
      sql: "",
      columns: ["realizado_rs"],
      data: [
        { realizado_rs: "50%" },
        { realizado_rs: "(0,50%)" },
        { realizado_rs: "R$ 1.234,56" },
        { realizado_rs: -10 },
        { realizado_rs: null }
      ],
      metadata: {},
      executiveSummary: { title: "Resumo executivo", paragraphs: [], highlights: [] }
    });

    const body = mocks.autoTable.mock.calls[1][1].body as string[][];
    expect(body.map((row) => row[0].replace(/\u00a0/g, " "))).toEqual([
      "50%",
      "(0,50%)",
      "R$ 1.234,56",
      "-R$ 10,00",
      ""
    ]);
  });

  it("formats columns named with a percent sign consistently with the result table", () => {
    exportExecutivePdf({
      question: "Pergunta",
      sql: "",
      columns: ["Margem %", "valor"],
      data: [
        { "Margem %": 0.5, valor: 0.5 },
        { "Margem %": "0,50%", valor: 12 },
        { "Margem %": -0.25, valor: null },
        { "Margem %": "indisponível", valor: 0 }
      ],
      metadata: {},
      executiveSummary: { title: "Resumo executivo", paragraphs: [], highlights: [] }
    });

    expect(mocks.autoTable.mock.calls[1][1].body).toEqual([
      ["50,00%", "0,5"],
      ["0,50%", "12"],
      ["-25,00%", ""],
      ["indisponível", "0"]
    ]);
  });

  it.each(["margemPerc", "percMargem", "PERC"])(
    "formats percentage column %s consistently with the result table",
    (column) => {
      const values = [0.5, -0.25, 12.5, 0];
      exportExecutivePdf({
        question: "Pergunta",
        sql: "",
        columns: [column],
        data: [...values.map((value) => ({ [column]: value })), { [column]: "0,50%" }, { [column]: "R$ 50,00" }],
        metadata: {},
        executiveSummary: { title: "Resumo executivo", paragraphs: [], highlights: [] }
      });

      expect(mocks.autoTable.mock.calls[1][1].body).toEqual([
        ...values.map((value) => [formatCellValue(column, value)]),
        ["0,50%"],
        ["R$ 50,00"]
      ]);
    }
  );

  it("formats the percentual_variacao alias as percentages in the PDF table", () => {
    exportExecutivePdf({
      question: "Pergunta",
      sql: "",
      columns: ["percentual_variacao"],
      data: [
        { percentual_variacao: 0.5 },
        { percentual_variacao: 12.5 },
        { percentual_variacao: "0,50%" },
        { percentual_variacao: null },
        { percentual_variacao: "indisponível" }
      ],
      metadata: {},
      executiveSummary: { title: "Resumo executivo", paragraphs: [], highlights: [] }
    });

    expect(mocks.autoTable.mock.calls[1][1].body).toEqual([
      ["50,00%"],
      ["12,50%"],
      ["0,50%"],
      [""],
      ["indisponível"]
    ]);
  });

  it.each(["\n", "\r\n", "\r"])("limits SQL preview lines with %j line endings", (ending) => {
    exportExecutivePdf({
      question: "Pergunta",
      sql: ["SELECT 1;", "SELECT 2;", "SELECT 3;"].join(ending),
      columns: [],
      data: [],
      metadata: {},
      executiveSummary: { title: "Resumo", paragraphs: [], highlights: [] },
      settings: { pdfMaxRows: 10, pdfMaxColumns: 8, pdfIncludeSql: true, pdfMaxSqlLines: 2 }
    });

    const texts = mocks.texts.map((entry) => entry.text);
    expect(texts).toContain("SELECT 1;");
    expect(texts).toContain("SELECT 2;");
    expect(texts).toContain("...");
    expect(texts).not.toContain("SELECT 3;");
    expect(texts).toContain("SQL truncada para visualização. SQL completa disponível na interface.");
  });

  it("keeps an untruncated SQL preview with mixed line endings", () => {
    exportExecutivePdf({
      question: "Pergunta",
      sql: "SELECT 1;\rSELECT 2;\r\nSELECT 3;\nSELECT 4;",
      columns: [],
      data: [],
      metadata: {},
      executiveSummary: { title: "Resumo", paragraphs: [], highlights: [] },
      settings: { pdfMaxRows: 10, pdfMaxColumns: 8, pdfIncludeSql: true, pdfMaxSqlLines: 4 }
    });

    const texts = mocks.texts.map((entry) => entry.text);
    for (const line of ["SELECT 1;", "SELECT 2;", "SELECT 3;", "SELECT 4;"]) {
      expect(texts).toContain(line);
    }
    expect(texts).not.toContain("...");
    expect(texts).not.toContain("SQL truncada para visualização. SQL completa disponível na interface.");
  });

  it("uses the real loaded row count in the header while visually limiting the table", () => {
    exportExecutivePdf({
      question: "Pergunta",
      sql: "SELECT 1",
      columns: ["entidade", "ranking_geral"],
      data: Array.from({ length: 25 }, (_, index) => ({
        entidade: `Item ${index + 1}`,
        ranking_geral: index + 1
      })),
      metadata: {
        row_count: 25
      },
      executiveSummary: {
        title: "Resumo executivo",
        paragraphs: ["Resumo"],
        highlights: []
      },
      settings: {
        pdfMaxRows: 5,
        pdfMaxColumns: 2,
        pdfIncludeSql: false,
        pdfMaxSqlLines: 20
      }
    });

    expect(mocks.autoTable.mock.calls[0][1].body).toContainEqual(["Linhas", "25"]);
    expect(mocks.autoTable.mock.calls[1][1].body).toHaveLength(5);
  });
});
