import React from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ExecutiveSummary } from "@/components/ExecutiveSummary";
import type { ExecutiveSummaryResult, ResultRow } from "@/lib/types";

let root: Root | null = null;
let container: HTMLDivElement | null = null;

function render(element: React.ReactElement) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);

  act(() => {
    root?.render(element);
  });

  return container;
}

function rerender(element: React.ReactElement) {
  act(() => {
    root?.render(element);
  });

  return container;
}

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

describe("ExecutiveSummary", () => {
  it.each(["rejected", "unavailable"])("reports clipboard failure (%s) and allows a successful retry", async (failure) => {
    const originalClipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");
    const writeText = vi.fn().mockRejectedValueOnce(new Error("permission denied")).mockResolvedValue(undefined);
    const backendSummary: ExecutiveSummaryResult = {
      title: "Resumo executivo",
      paragraphs: ["Resultado financeiro disponível."],
      highlights: ["Destaque"]
    };

    try {
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: failure === "unavailable" ? undefined : { writeText }
      });
      const view = render(<ExecutiveSummary columns={[]} data={[]} backendSummary={backendSummary} />);
      const copyButton = Array.from(view.querySelectorAll("button")).find((button) =>
        button.textContent?.includes("Copiar resumo")
      )!;

      await act(async () => { copyButton.click(); });
      expect(view.querySelector('[role="alert"]')?.textContent).toContain("Não foi possível copiar o resumo");
      expect(view.textContent).toContain("Resultado financeiro disponível.");
      expect(copyButton.textContent).toContain("Copiar resumo");

      if (failure === "unavailable") {
        writeText.mockReset().mockResolvedValue(undefined);
        Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
      }
      await act(async () => { copyButton.click(); });
      expect(writeText).toHaveBeenLastCalledWith(
        "Resumo executivo\n\nResultado financeiro disponível.\n\nPrincipais destaques:\n- Destaque"
      );
      expect(view.querySelector('[role="alert"]')).toBeNull();
      expect(copyButton.textContent).toContain("Copiado");
    } finally {
      if (originalClipboard) Object.defineProperty(navigator, "clipboard", originalClipboard);
      else Reflect.deleteProperty(navigator, "clipboard");
    }
  });

  it("uses backend summary only as fallback when there are no result rows", () => {
    const backendSummary: ExecutiveSummaryResult = {
      title: "Resumo executivo",
      paragraphs: [
        "A análise identifica os maiores estouros de orçamento do mês, excluindo Receita de Vendas e priorizando as maiores variações negativas em ranking global."
      ],
      highlights: ["Ranking utilizado: ranking_geral."],
      warnings: ["Receita de Vendas não deve entrar nesta leitura de estouro de orçamento."],
      intent: "estouro_orcamento",
      generated_by: "watson_orchestration"
    };
    const onSummaryGenerated = vi.fn();
    const view = render(
      <ExecutiveSummary
        question="Quais as contas que tiveram maiores estouros de orçamento no mês?"
        columns={["conta_contabil", "variancia_rs"]}
        data={[]}
        backendSummary={backendSummary}
        onSummaryGenerated={onSummaryGenerated}
      />
    );

    expect(view.textContent).toContain("A análise identifica os maiores estouros de orçamento");
    expect(view.textContent).toContain("Ranking utilizado: ranking_geral.");
    expect(view.textContent).toContain("Receita de Vendas não deve entrar nesta leitura");
    expect(view.textContent).toContain("Resumo executivo gerado pelo serviço de orquestração.");
    expect(view.textContent).toContain("Resumo recebido do backend");
    expect(view.textContent).not.toContain("Interpretação automática baseada no resultado carregado");
    expect(view.textContent).not.toContain("Regerar resumo");
    expect(onSummaryGenerated).toHaveBeenCalledWith(backendSummary, undefined);
  });

  it("prefers local normalized summary when result rows exist even with backendSummary", () => {
    const backendSummary: ExecutiveSummaryResult = {
      title: "Resumo executivo",
      paragraphs: ["Resumo antigo da orquestração."],
      highlights: ["Maior variação positiva: B com -R$ 16.759,68."],
      generated_by: "watson_orchestration"
    };
    const view = render(
      <ExecutiveSummary
        columns={[
          "grupo_dre",
          "realizado_rs",
          "orcado_rs",
          "variancia_rs",
          "variancia_perc",
          "tipo_variacao"
        ]}
        data={[
          { grupo_dre: "A", variancia_rs: -562193.32 },
          { grupo_dre: "B", variancia_rs: -16759.68 }
        ]}
        backendSummary={backendSummary}
      />
    );

    expect(view.textContent).toContain("Maior variação negativa");
    expect(view.textContent).not.toContain("Maior variação positiva");
    expect(view.textContent).not.toContain("Resumo executivo gerado pelo serviço de orquestração.");
    expect(view.textContent).not.toContain("Resumo recebido do backend");
    expect(view.textContent).toContain("Interpretação automática baseada no resultado carregado");
    expect(view.textContent).toContain(
      "Resumo executivo gerado a partir dos resultados normalizados da interface."
    );
  });

  it("uses local fallback only when backendSummary is absent", () => {
    const data: ResultRow[] = [
      {
        tipo_impacto: "Estouro de despesas/custos",
        grupo_dre: "05 - CMV",
        subgrupo: "CMV",
        conta_contabil: "5.03.01.01.01",
        realizado_rs: -851264.6,
        orcado_rs: 0,
        variancia_rs: -851264.6,
        variancia_perc: -14.47,
        ranking_no_tipo: 1
      }
    ];
    const view = render(
      <ExecutiveSummary
        question="Quais as contas que tiveram maiores estouros de orçamento no mês?"
        columns={[
          "tipo_impacto",
          "grupo_dre",
          "subgrupo",
          "conta_contabil",
          "realizado_rs",
          "orcado_rs",
          "variancia_rs",
          "variancia_perc",
          "ranking_no_tipo"
        ]}
        data={data}
      />
    );

    expect(view.textContent).toContain("Regerar resumo");
    expect(view.textContent).toContain("Interpretação automática baseada no resultado carregado");
    expect(view.textContent).not.toContain("Resumo recebido do backend");
    expect(view.textContent).toContain(
      "Resumo executivo gerado a partir dos resultados normalizados da interface."
    );
    expect(view.textContent).toContain("Maior variação negativa");
    expect(view.textContent).toContain("Maiores estouros de orçamento");
  });

  it("updates the source label when rows or the backend summary change", () => {
    const backendSummary: ExecutiveSummaryResult = {
      title: "Resumo executivo",
      paragraphs: ["Resumo do backend."],
      highlights: []
    };
    const view = render(<ExecutiveSummary columns={["nome"]} data={[]} backendSummary={backendSummary} />);

    expect(view.textContent).toContain("Resumo recebido do backend");

    rerender(<ExecutiveSummary columns={["nome"]} data={[{ nome: "Linha" }]} backendSummary={backendSummary} />);
    expect(view.textContent).toContain("Interpretação automática baseada no resultado carregado");
    expect(view.textContent).not.toContain("Resumo recebido do backend");
    expect(view.textContent).not.toContain("Resumo do backend.");

    rerender(<ExecutiveSummary columns={["nome"]} data={[]} />);
    expect(view.textContent).toContain("Análise gerada localmente para o resultado sem linhas");
    expect(view.textContent).not.toContain("Resumo recebido do backend");
    expect(view.textContent).not.toContain("Interpretação automática baseada no resultado carregado");

    rerender(<ExecutiveSummary columns={["nome"]} data={[]} backendSummary={backendSummary} />);
    expect(view.textContent).toContain("Resumo recebido do backend");
    expect(view.textContent).toContain("Resumo do backend.");
    expect(view.textContent).not.toContain("Análise gerada localmente para o resultado sem linhas");
  });

  it("recalculates summary when a later execution returns a different dataset", () => {
    const onSummaryGenerated = vi.fn();
    const firstRows = Array.from({ length: 5 }, (_, index) => ({
      nome: `Linha ${index + 1}`,
      valor: index + 1
    }));
    const secondRows = Array.from({ length: 10 }, (_, index) => ({
      entidade: `Entidade ${index + 1}`,
      ranking_geral: index + 1
    }));

    const view = render(
      <ExecutiveSummary
        key="query-1"
        resultKey="query-1"
        columns={["nome", "valor", "a", "b", "c"]}
        data={firstRows}
        onSummaryGenerated={onSummaryGenerated}
      />
    );

    expect(view.textContent).toContain("5 linhas e 5 colunas");

    rerender(
      <ExecutiveSummary
        key="query-2"
        resultKey="query-2"
        columns={["entidade", "ranking_geral"]}
        data={secondRows}
        onSummaryGenerated={onSummaryGenerated}
      />
    );

    expect(view.textContent).not.toContain("5 linhas e 5 colunas");
    expect(view.textContent).toContain("10 linhas");
    expect(view.textContent).toContain("ranking_geral");
    expect(onSummaryGenerated).toHaveBeenLastCalledWith(
      expect.objectContaining({
        highlights: expect.arrayContaining([expect.stringContaining("ranking_geral")])
      }),
      "query-2"
    );
  });
});
