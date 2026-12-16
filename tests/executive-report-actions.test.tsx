import React from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ExecutiveReportActions } from "@/components/ExecutiveReportActions";
import { buildExecutiveReportMarkdown } from "@/lib/executive-report-markdown";
import * as pdf from "@/lib/exportExecutivePdf";
import type { ExecutiveSummaryResult } from "@/lib/types";

let root: Root | null = null;
let container: HTMLDivElement | null = null;

const summary: ExecutiveSummaryResult = {
  title: "Resumo executivo",
  paragraphs: [
    "A análise identifica os maiores estouros de orçamento do mês, excluindo Receita de Vendas e priorizando as maiores variações negativas em ranking global."
  ],
  highlights: ["Ranking utilizado: ranking_geral."],
  warnings: [
    "Receita de Vendas não deve entrar nesta leitura de estouro de orçamento; receita abaixo do orçamento pertence à análise de variação geral do resultado."
  ],
  intent: "estouro_orcamento"
};

function renderActions(backendMarkdown?: string | null, rowCount = 1, pdfMaxRows?: number, truncated?: boolean) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);

  act(() => {
    root?.render(
      <ExecutiveReportActions
        question="Quais as contas que tiveram maiores estouros de orçamento no mês?"
        sql="SELECT * FROM dev_lakehouse.main_gold.resultado LIMIT 100"
        columns={["conta_contabil", "variancia_rs"]}
        data={Array.from({ length: rowCount }, () => ({
          conta_contabil: "5.03.01.01.01",
          variancia_rs: -851264.6
        }))}
        metadata={{
          agent_version: "v2.0.7.1",
          detected_intent: "estouro_orcamento",
          validation_status: "aprovado",
          query_id: "d12eaaf4",
          row_count: 30,
          execution_time_ms: 100,
          success: true
        }}
        executiveSummary={summary}
        truncated={truncated}
        backendMarkdown={backendMarkdown}
        settings={pdfMaxRows === undefined ? undefined : {
          pdfMaxRows,
          pdfMaxColumns: 8,
          pdfIncludeSql: true,
          pdfMaxSqlLines: 120,
          markdownIncludeSql: true
        }}
      />
    );
  });

  return container;
}

function clickButton(label: string) {
  const buttons = Array.from(document.querySelectorAll("button"));
  const button = buttons.find((item) => item.textContent?.includes(label));

  expect(button).toBeTruthy();

  act(() => {
    button?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
}

beforeEach(() => {
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: {
      writeText: vi.fn().mockResolvedValue(undefined)
    }
  });
  vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:markdown");
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
});

afterEach(() => {
  if (root) {
    act(() => {
      root?.unmount();
    });
  }

  container?.remove();
  root = null;
  container = null;
  vi.restoreAllMocks();
});

describe("ExecutiveReportActions", () => {
  it.each([0, 49, 50])("shows the PDF limit without a truncation count for %i rows", (rowCount) => {
    const view = renderActions(null, rowCount, 50);
    const button = Array.from(view.querySelectorAll("button")).find((item) =>
      item.textContent?.includes("Exportar PDF")
    );
    const notice = button?.parentElement?.querySelector("p");

    expect(notice?.textContent).toContain("O PDF inclui até as primeiras 50 linhas da tabela");
    expect(notice?.textContent).not.toContain("Total de linhas carregadas");
    expect(button?.getAttribute("aria-describedby")).toBe(notice?.id);
  });

  it.each([51, 75])("shows the actual loaded total next to the PDF action for %i rows", (rowCount) => {
    const view = renderActions(null, rowCount, 50);
    const button = Array.from(view.querySelectorAll("button")).find((item) =>
      item.textContent?.includes("Exportar PDF")
    );
    const notice = button?.parentElement?.querySelector("p");

    expect(notice?.textContent).toContain("até as primeiras 50 linhas");
    expect(notice?.textContent).toContain(`Total de linhas carregadas: ${rowCount}.`);
    expect(button?.getAttribute("aria-describedby")).toBe(notice?.id);
  });

  it("reflects the configured and default PDF limits, not just the maximum of 50", () => {
    let view = renderActions(null, 12, 5);
    expect(view.textContent).toContain("até as primeiras 5 linhas da tabela");
    expect(view.textContent).toContain("Total de linhas carregadas: 12.");

    act(() => root?.unmount());
    view.remove();
    root = null;
    container = null;

    view = renderActions(null, 12);
    expect(view.textContent).toContain("até as primeiras 10 linhas da tabela");
    expect(view.textContent).toContain("máximo configurável: 50");
    expect(view.textContent).toContain("Total de linhas carregadas: 12.");
  });

  it("shows only own values for sparse prototype-named columns in the preview", () => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    const rows = [
      JSON.parse('{"nome":"Ausente"}'),
      JSON.parse('{"nome":"Presente","toString":"texto","constructor":0,"__proto__":false,"hasOwnProperty":null}')
    ];

    act(() => {
      root!.render(
        <ExecutiveReportActions
          question="Pergunta"
          sql=""
          columns={["nome", "toString", "constructor", "__proto__", "hasOwnProperty"]}
          data={rows}
          metadata={{}}
          executiveSummary={summary}
        />
      );
    });
    clickButton("Visualizar relatório");

    const cells = Array.from(container.querySelectorAll("tbody tr"), (row) =>
      Array.from(row.querySelectorAll("td"), (cell) => cell.textContent)
    );
    expect(cells).toEqual([
      ["Ausente", "", "", "", ""],
      ["Presente", "texto", "0", "false", ""]
    ]);
  });

  it("copies backendMarkdown when provided", async () => {
    const backendMarkdown = "# Agente SQL Financeiro DuckLake — Relatório Executivo\n\nbackend";
    renderActions(backendMarkdown);

    clickButton("Copiar relatório");
    await vi.waitFor(() => {
      expect(navigator.clipboard.writeText).toHaveBeenCalledWith(backendMarkdown);
    });
  });

  it("downloads backendMarkdown as a markdown file", () => {
    const backendMarkdown = "# Agente SQL Financeiro DuckLake — Relatório Executivo\n\nbackend";
    const createElementSpy = vi.spyOn(document, "createElement");
    renderActions(backendMarkdown);

    clickButton("Baixar Markdown");

    const blobArg = vi.mocked(URL.createObjectURL).mock.calls[0][0] as Blob;
    expect(blobArg.type).toBe("text/markdown;charset=utf-8");
    expect(createElementSpy).toHaveBeenCalledWith("a");
    const anchor = createElementSpy.mock.results
      .map((result) => result.value)
      .find((value): value is HTMLAnchorElement => value instanceof HTMLAnchorElement);
    expect(anchor?.download).toMatch(/^agente-sql-ducklake-relatorio-\d{4}-\d{2}-\d{2}-\d{2}-\d{2}-d12eaaf4\.md$/);
  });

  it("cleans up a failed Markdown download and permits a retry", () => {
    renderActions(null);
    vi.mocked(HTMLAnchorElement.prototype.click).mockImplementationOnce(() => {
      throw new Error("Download indisponível");
    });

    clickButton("Baixar Markdown");

    expect(container?.textContent).toContain("Não foi possível baixar o relatório em Markdown.");
    expect(document.querySelector('a[href="blob:markdown"]')).toBeNull();
    expect(URL.revokeObjectURL).toHaveBeenCalledTimes(1);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:markdown");

    clickButton("Baixar Markdown");

    expect(container?.textContent).not.toContain("Não foi possível baixar o relatório em Markdown.");
    expect(container?.textContent).toContain("Baixado");
    expect(document.querySelector('a[href="blob:markdown"]')).toBeNull();
    expect(URL.revokeObjectURL).toHaveBeenCalledTimes(2);
  });

  it("includes the partial-result warning in copied and downloaded fallback markdown", async () => {
    renderActions(null, 1);

    clickButton("Copiar relatório");
    await vi.waitFor(() => expect(navigator.clipboard.writeText).toHaveBeenCalled());
    const copied = vi.mocked(navigator.clipboard.writeText).mock.calls[0][0];
    expect(copied).toContain("Resultado parcial: 1 de 30 linhas informadas foram carregadas.");

    clickButton("Baixar Markdown");
    const blob = vi.mocked(URL.createObjectURL).mock.calls[0][0] as Blob;
    expect(await blob.text()).toBe(copied);
  });

  it("propagates explicit truncation to PDF export even when the count matches", () => {
    const exportPdf = vi.spyOn(pdf, "exportExecutivePdf").mockImplementation(() => undefined);
    renderActions(null, 30, undefined, true);
    clickButton("Exportar PDF");
    expect(exportPdf).toHaveBeenCalledWith(expect.objectContaining({
      truncated: true,
      metadata: expect.objectContaining({ row_count: 30 }),
      data: expect.arrayContaining([{ conta_contabil: "5.03.01.01.01", variancia_rs: -851264.6 }])
    }));
  });

  it("propagates explicit truncation to fallback markdown even when the count matches", async () => {
    renderActions(null, 30, undefined, true);
    clickButton("Copiar relatório");
    await vi.waitFor(() => expect(navigator.clipboard.writeText).toHaveBeenCalled());
    const copied = vi.mocked(navigator.clipboard.writeText).mock.calls[0][0];
    expect(copied).toContain("sinalizado como truncado");
    expect(copied).toContain("Total de linhas carregadas: 30");
  });

  it("downloads fallback markdown when backendMarkdown is absent", () => {
    renderActions(null);

    clickButton("Baixar Markdown");

    const blobArg = vi.mocked(URL.createObjectURL).mock.calls[0][0] as Blob;
    expect(blobArg.type).toBe("text/markdown;charset=utf-8");
    expect(blobArg.size).toBeGreaterThan(0);
  });

  it("can omit SQL from fallback markdown without changing backendMarkdown behavior", () => {
    const fallback = buildExecutiveReportMarkdown({
      question: "Pergunta",
      sql: "SELECT 1",
      metadata: { query_id: "abc" },
      executiveSummary: summary,
      includeSql: false
    });

    expect(fallback).not.toContain("```sql");
    expect(fallback).not.toContain("SELECT 1");
    expect(fallback).toContain("## Observações e alertas");
  });
});
