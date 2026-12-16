import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ExecutiveReportHistoryPanel } from "@/components/ExecutiveReportHistoryPanel";
import { readExecutiveReportHistory } from "@/lib/executive-report-history";
import type { ExecutiveReportHistoryItem } from "@/lib/types";

let root: Root | null = null;
let container: HTMLDivElement | null = null;

const recent: ExecutiveReportHistoryItem = {
  id: "recent", query_id: "q-001", question: "Análise de receitas",
  sql: "", markdown: "# Relatório salvo\nConteúdo sintético",
  generated_at: new Date(Date.now() - 86400000).toISOString(),
  summary: { title: "Receitas do mês", paragraphs: ["Resumo salvo"],
    highlights: ["Destaque salvo"], warnings: ["Observação salva"] }
};
const old: ExecutiveReportHistoryItem = {
  ...recent, id: "old", query_id: "q-002", question: "Despesas operacionais",
  generated_at: new Date(Date.now() - 40 * 86400000).toISOString(),
  summary: { title: "Custos históricos", paragraphs: ["Resumo antigo"], highlights: [] }
};

function render(items = [recent, old]) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  const onRemoveItem = vi.fn(), onClearHistory = vi.fn();
  act(() => root?.render(<ExecutiveReportHistoryPanel items={items}
    onRemoveItem={onRemoveItem} onClearHistory={onClearHistory} />));
  return { onRemoveItem, onClearHistory };
}

function search(value: string) {
  const input = container!.querySelector<HTMLInputElement>('input[type="search"]')!;
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
function click(label: string) {
  const button = Array.from(container!.querySelectorAll("button"))
    .find((item) => item.textContent?.trim() === label);
  expect(button).toBeTruthy();
  act(() => button!.click());
}

afterEach(() => {
  if (root) act(() => root?.unmount());
  container?.remove(); root = null; container = null;
  vi.restoreAllMocks();
});

describe("Executive report library", () => {
  it("distinguishes missing row counts from zero and populated counts in saved reports", () => {
    const userId = "row-count-test";
    const key = `ducklake:report-history:${userId}`;
    const records = [
      { ...recent, id: "missing", summary: { ...recent.summary, title: "Sem contagem" } },
      { ...recent, id: "zero", row_count: 0, summary: { ...recent.summary, title: "Resultado vazio" } },
      { ...recent, id: "populated", row_count: 12, summary: { ...recent.summary, title: "Resultado com dados" } }
    ];
    window.localStorage.setItem(key, JSON.stringify(records));
    try {
      render(readExecutiveReportHistory(userId));
      const card = (title: string) => Array.from(container!.querySelectorAll("h3"))
        .find((heading) => heading.textContent === title)?.parentElement?.textContent;
      expect(card("Sem contagem")).toContain("Linhas não informadas");
      expect(card("Sem contagem")).not.toContain("0 linhas");
      expect(card("Resultado vazio")).toContain("0 linhas");
      expect(card("Resultado com dados")).toContain("12 linhas");
    } finally {
      window.localStorage.removeItem(key);
    }
  });

  it("finds a report by accent-insensitive title, question and query ID", () => {
    render();
    expect(container!.textContent).toContain("2 de 2 relatórios");
    search("analise receitas");
    expect(container!.textContent).toContain("1 de 2 relatórios");
    expect(container!.textContent).not.toContain("Custos históricos");
    search("q-002");
    expect(container!.textContent).toContain("Custos históricos");
    expect(container!.textContent).not.toContain("Receitas do mês");
    search("sem correspondência");
    expect(container!.textContent).toContain("Nenhum relatório corresponde aos filtros.");
    click("Limpar filtros");
    expect(container!.textContent).toContain("2 de 2 relatórios");
  });
  it("filters periods and restores the full library", () => {
    render();
    const select = container!.querySelector("select")!;
    act(() => { select.value = "7"; select.dispatchEvent(new Event("change", { bubbles: true })); });
    expect(container!.textContent).toContain("1 de 2 relatórios");
    expect(container!.textContent).not.toContain("Custos históricos");
    click("Limpar filtros");
    expect(container!.textContent).toContain("2 de 2 relatórios");
  });
  it("reopens and copies a saved report without a new query", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    const calls = render();
    click("Abrir relatório");
    expect(container!.querySelector('[aria-label="Relatório salvo"]')?.textContent)
      .toContain("Resumo salvo");
    expect(container!.textContent).toContain("Destaque salvo");
    expect(container!.textContent).toContain("Observação salva");
    expect(container!.textContent).not.toContain("Resumo antigo");
    await act(async () => { click("Copiar Markdown"); });
    expect(writeText).toHaveBeenCalledWith(recent.markdown);
    expect(calls.onRemoveItem).not.toHaveBeenCalled();
    expect(calls.onClearHistory).not.toHaveBeenCalled();
    click("Fechar relatório");
    expect(container!.querySelector('[aria-label="Relatório salvo"]')).toBeNull();
  });
  it("preserves the distinction between filtering and deleting history", () => {
    const { onRemoveItem, onClearHistory } = render();
    search("q-002");
    click("Remover");
    expect(onRemoveItem).toHaveBeenCalledWith(old.id);
    expect(onClearHistory).not.toHaveBeenCalled();
    vi.spyOn(window, "confirm").mockReturnValue(false);
    click("Limpar histórico");
    expect(onClearHistory).not.toHaveBeenCalled();
  });
});

describe("Executive report comparison", () => {
  const third: ExecutiveReportHistoryItem = {
    ...recent, id: "third", query_id: "q-003", question: "Terceira pergunta",
    summary: { title: "Terceiro relatório", paragraphs: ["Terceiro resumo"], highlights: [] }
  };

  function boxes() {
    return Array.from(container!.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'));
  }

  function comparison() {
    return container!.querySelector<HTMLElement>('[aria-label="Comparação de relatórios"]');
  }

  function toggle(index: number) {
    act(() => boxes()[index].click());
  }

  it("compares two distinct reports and allows deselection and replacement", () => {
    const calls = render([recent, old, third]);
    toggle(0);
    expect(comparison()).toBeNull();
    toggle(1);
    const view = comparison()!;
    expect(view).not.toBeNull();
    const articles = view.querySelectorAll("article");
    expect(articles).toHaveLength(2);
    expect(articles[0].textContent).toContain(recent.question);
    expect(articles[0].textContent).toContain(recent.summary.title);
    expect(articles[0].textContent).toContain("Resumo salvo");
    expect(articles[0].textContent).toContain("Destaque salvo");
    expect(articles[0].textContent).toContain("Observação salva");
    expect(articles[0].textContent).toContain("Data:");
    expect(articles[1].textContent).toContain(old.question);
    expect(articles[1].textContent).toContain(old.summary.title);
    expect(articles[1].textContent).toContain("Resumo antigo");
    expect(articles[1].textContent).toContain("Nenhum destaque salvo.");
    expect(articles[1].textContent).toContain("Nenhuma observação salva.");
    expect(view.querySelector(".md\\:grid-cols-2")).not.toBeNull();
    expect(boxes()[2].disabled).toBe(true);
    toggle(0);
    expect(comparison()).toBeNull();
    expect(boxes()[2].disabled).toBe(false);
    toggle(2);
    expect(comparison()!.textContent).toContain("Terceiro resumo");
    expect(comparison()!.textContent).not.toContain("Resumo salvo");
    expect(calls.onRemoveItem).not.toHaveBeenCalled();
    expect(calls.onClearHistory).not.toHaveBeenCalled();
  });

  it("discards hidden selections when search or period filters change", () => {
    render();
    toggle(0);
    toggle(1);
    search("q-001");
    expect(comparison()).toBeNull();
    expect(boxes()[0].checked).toBe(true);
    click("Limpar filtros");
    expect(boxes()[0].checked).toBe(true);
    expect(boxes()[1].checked).toBe(false);
    toggle(1);
    const select = container!.querySelector("select")!;
    act(() => { select.value = "7"; select.dispatchEvent(new Event("change", { bubbles: true })); });
    expect(comparison()).toBeNull();
    click("Limpar filtros");
    expect(boxes()[0].checked).toBe(true);
    expect(boxes()[1].checked).toBe(false);
  });

  it("discards removed selections and does not restore them if an item returns", () => {
    const calls = render();
    toggle(0);
    toggle(1);
    click("Remover");
    expect(calls.onRemoveItem).toHaveBeenCalledWith(recent.id);
    act(() => root!.render(<ExecutiveReportHistoryPanel items={[old]}
      onRemoveItem={calls.onRemoveItem} onClearHistory={calls.onClearHistory} />));
    expect(comparison()).toBeNull();
    expect(boxes()[0].checked).toBe(true);
    act(() => root!.render(<ExecutiveReportHistoryPanel items={[recent, old]}
      onRemoveItem={calls.onRemoveItem} onClearHistory={calls.onClearHistory} />));
    expect(boxes()[0].checked).toBe(false);
    expect(boxes()[1].checked).toBe(true);
    expect(comparison()).toBeNull();
  });

  it("renders saved summary text without exposing SQL or Markdown as content", () => {
    const synthetic = {
      ...recent, sql: "SECRET SQL", markdown: "SECRET MARKDOWN",
      summary: { ...recent.summary, paragraphs: ["<strong>Texto literal</strong>"] }
    };
    render([synthetic, old]);
    toggle(0);
    toggle(1);
    expect(comparison()!.textContent).toContain("<strong>Texto literal</strong>");
    expect(comparison()!.querySelector("strong")).toBeNull();
    expect(comparison()!.textContent).not.toContain("SECRET SQL");
    expect(comparison()!.textContent).not.toContain("SECRET MARKDOWN");
  });
});
