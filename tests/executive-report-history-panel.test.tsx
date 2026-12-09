import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ExecutiveReportHistoryPanel } from "@/components/ExecutiveReportHistoryPanel";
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
