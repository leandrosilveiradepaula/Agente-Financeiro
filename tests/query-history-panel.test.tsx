import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { QueryHistoryPanel } from "@/components/QueryHistoryPanel";
import type { QueryHistoryItem } from "@/lib/types";

let root: Root | null = null;
let container: HTMLDivElement;

const recent: QueryHistoryItem = {
  id: "recent", pergunta: "Receita líquida", sql: "SELECT região",
  agent_version: "v1", detected_intent: "receita", validation_status: "aprovado",
  created_at: new Date().toISOString(), executed_watson: false
};
const old: QueryHistoryItem = {
  ...recent, id: "old", pergunta: "Custos antigos", sql: "SELECT despesas",
  created_at: new Date(Date.now() - 40 * 86400000).toISOString()
};

function render(items = [recent, old]) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  const onSelectItem = vi.fn(), onRemoveItem = vi.fn(), onClearHistory = vi.fn();
  act(() => root!.render(<QueryHistoryPanel items={items} onSelectItem={onSelectItem}
    onRemoveItem={onRemoveItem} onClearHistory={onClearHistory} />));
  return { onSelectItem, onRemoveItem, onClearHistory };
}

function search(value: string) {
  const input = container.querySelector<HTMLInputElement>('input[type="search"]')!;
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function click(label: string) {
  const button = Array.from(container.querySelectorAll("button"))
    .find((item) => item.textContent?.trim() === label);
  expect(button).toBeTruthy();
  act(() => button!.click());
}

afterEach(() => {
  if (root) act(() => root!.unmount());
  root = null;
  container?.remove();
});

describe("QueryHistoryPanel filters", () => {
  it("combines search and period, restores items and preserves item actions", () => {
    const calls = render();
    search("REGIAO");
    expect(container.textContent).toContain("Receita líquida");
    expect(container.textContent).not.toContain("Custos antigos");
    click("Recarregar");
    click("Remover item");
    expect(calls.onSelectItem).toHaveBeenCalledWith(recent);
    expect(calls.onRemoveItem).toHaveBeenCalledWith("recent");
    search("despesas");
    const select = container.querySelector("select")!;
    act(() => { select.value = "7"; select.dispatchEvent(new Event("change", { bubbles: true })); });
    expect(container.textContent).toContain("Nenhuma consulta corresponde aos filtros.");
    expect(container.textContent).toContain("0 de 2 consultas");
    click("Limpar filtros");
    expect(container.textContent).toContain("Receita líquida");
    expect(container.textContent).toContain("Custos antigos");
    click("Limpar");
    expect(calls.onClearHistory).toHaveBeenCalledOnce();
  });

  it("keeps the original empty history message", () => {
    render([]);
    expect(container.textContent).toContain("Nenhuma pergunta no histórico ainda.");
    expect(container.textContent).not.toContain("Nenhuma consulta corresponde aos filtros.");
  });
});
