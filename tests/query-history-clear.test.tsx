import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Home from "@/app/page";
import { readQueryHistory, writeQueryHistory } from "@/lib/history";
import type { QueryHistoryItem } from "@/lib/types";

vi.mock("@/components/SqlEditor", () => ({ SqlEditor: () => null }));

const items: QueryHistoryItem[] = [
  {
    id: "one", pergunta: "Receita", sql: "SELECT receita", agent_version: "v1",
    detected_intent: "receita", validation_status: "aprovado",
    created_at: "2024-01-01T00:00:00Z", executed_watson: false
  },
  {
    id: "two", pergunta: "Despesas", sql: "SELECT despesas", agent_version: "v1",
    detected_intent: "despesas", validation_status: "aprovado",
    created_at: "2024-01-02T00:00:00Z", executed_watson: false
  }
];

let container: HTMLDivElement;
let root: Root;

function response(data: unknown) {
  return { ok: true, json: async () => data } as Response;
}

function clickIn(element: Element, label: string) {
  const button = Array.from(element.querySelectorAll("button"))
    .find((candidate) => candidate.textContent?.trim() === label);
  expect(button, `button ${label}`).toBeTruthy();
  act(() => button!.click());
}

beforeEach(() => {
  localStorage.clear();
  writeQueryHistory(items, "user-1");
  writeQueryHistory(items, "other-user");
  vi.stubGlobal("fetch", vi.fn((input: RequestInfo | URL) => {
    switch (String(input)) {
      case "/api/auth/session": return Promise.resolve(response({ authenticated: true, user: { id: "user-1" } }));
      case "/api/account/policy": return Promise.resolve(response({ success: true, policy: {
        can_generate_sql: true, can_execute_sql: true, can_view_sql: true, can_view_own_runs: true
      } }));
      case "/api/history/runs": return Promise.resolve(response({ items: [] }));
      default: throw new Error(`Unexpected fetch: ${String(input)}`);
    }
  }));
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  localStorage.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("query history clear confirmation", () => {
  it("cancels without changing history, then clears all local items on confirmation even with a filter", async () => {
    const browserConfirm = vi.spyOn(window, "confirm");
    await act(async () => { root.render(<Home />); });
    const search = container.querySelector<HTMLInputElement>('input[placeholder="Pergunta ou SQL"]')!;
    expect(search).toBeTruthy();
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(search, "Receita");
      search.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const panel = search.closest("section")!;
    expect(panel.textContent).toContain("1 de 2 consultas");
    clickIn(panel, "Limpar");
    let confirmation = panel.querySelector('[aria-label="Confirmação de limpeza do histórico"]')!;
    expect(confirmation.textContent).toContain("incluindo consultas ocultas pelos filtros");
    expect(Array.from(confirmation.querySelectorAll("button")).map((button) => button.textContent?.trim()))
      .toEqual(["Confirmar", "Cancelar"]);
    expect(readQueryHistory("user-1")).toEqual(items);
    clickIn(confirmation, "Cancelar");
    expect(panel.querySelector('[aria-label="Confirmação de limpeza do histórico"]')).toBeNull();
    expect(panel.textContent).toContain("1 de 2 consultas");
    expect(readQueryHistory("user-1")).toEqual(items);

    clickIn(panel, "Limpar");
    confirmation = panel.querySelector('[aria-label="Confirmação de limpeza do histórico"]')!;
    clickIn(confirmation, "Confirmar");
    expect(panel.textContent).toContain("Nenhuma pergunta no histórico ainda.");
    expect(panel.querySelector('[aria-label="Confirmação de limpeza do histórico"]')).toBeNull();
    expect(readQueryHistory("user-1")).toEqual([]);
    expect(readQueryHistory("other-user")).toEqual(items);
    expect(browserConfirm).not.toHaveBeenCalled();
  });
});
