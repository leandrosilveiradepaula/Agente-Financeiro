import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { QueryHistoryPanel } from "@/components/QueryHistoryPanel";
import { sanitizeQueryHistoryForPolicy } from "@/lib/history";
import type { QueryHistoryItem } from "@/lib/types";

let root: Root | null = null;
let container: HTMLDivElement;
const clipboardDescriptor = Object.getOwnPropertyDescriptor(navigator, "clipboard");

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
  vi.useRealTimers();
  if (clipboardDescriptor) Object.defineProperty(navigator, "clipboard", clipboardDescriptor);
  else Reflect.deleteProperty(navigator, "clipboard");
  localStorage.removeItem("ducklake:query-history:test-user");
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
    expect(calls.onClearHistory).not.toHaveBeenCalled();
    click("Confirmar");
    expect(calls.onClearHistory).toHaveBeenCalledOnce();
  });

  it("keeps the original empty history message", () => {
    render([]);
    expect(container.textContent).toContain("Nenhuma pergunta no histórico ainda.");
    expect(container.textContent).not.toContain("Nenhuma consulta corresponde aos filtros.");
  });

  it("dismisses a pending confirmation if the history becomes empty", () => {
    const calls = render([recent]);
    click("Limpar");
    act(() => root!.render(<QueryHistoryPanel items={[]} {...calls} />));
    expect(container.textContent).toContain("Nenhuma pergunta no histórico ainda.");
    act(() => root!.render(<QueryHistoryPanel items={[recent]} {...calls} />));
    expect(container.textContent).not.toContain("Confirmar");
    click("Limpar");
    expect(container.textContent).toContain("Confirmar");
    expect(calls.onClearHistory).not.toHaveBeenCalled();
  });
});

describe("QueryHistoryPanel SQL copy", () => {
  it("copies the chosen item's exact SQL, confirms temporarily and leaves history actions untouched", async () => {
    vi.useFakeTimers();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    const item = { ...old, sql: "  SELECT despesas;\n" };
    const saved = JSON.stringify([recent, item]);
    localStorage.setItem("ducklake:query-history:test-user", saved);
    const calls = render([recent, item]);
    const buttons = Array.from(container.querySelectorAll("button"))
      .filter((button) => button.textContent?.trim() === "Copiar SQL");
    expect(buttons).toHaveLength(2);
    await act(async () => { buttons[1].click(); });
    expect(writeText).toHaveBeenCalledOnce();
    expect(writeText).toHaveBeenCalledWith(item.sql);
    expect(buttons[1].parentElement?.textContent).toContain("SQL copiada");
    expect(buttons[0].parentElement?.textContent).not.toContain("SQL copiada");
    expect(calls.onSelectItem).not.toHaveBeenCalled();
    expect(calls.onRemoveItem).not.toHaveBeenCalled();
    expect(calls.onClearHistory).not.toHaveBeenCalled();
    expect(localStorage.getItem("ducklake:query-history:test-user")).toBe(saved);
    act(() => { vi.advanceTimersByTime(2500); });
    expect(container.textContent).not.toContain("SQL copiada");
    expect(container.textContent).toContain("2 de 2 consultas");
  });

  it("reports copy failure without changing history and allows retry", async () => {
    const writeText = vi.fn().mockRejectedValueOnce(new Error("denied")).mockResolvedValueOnce(undefined);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    const saved = JSON.stringify([recent]);
    localStorage.setItem("ducklake:query-history:test-user", saved);
    const calls = render([recent]);
    await act(async () => { click("Copiar SQL"); });
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("Não foi possível copiar a SQL");
    expect(container.textContent).toContain(recent.pergunta);
    expect(container.textContent).not.toContain("SQL copiada");
    expect(calls.onSelectItem).not.toHaveBeenCalled();
    expect(calls.onRemoveItem).not.toHaveBeenCalled();
    expect(calls.onClearHistory).not.toHaveBeenCalled();
    expect(localStorage.getItem("ducklake:query-history:test-user")).toBe(saved);
    await act(async () => { click("Copiar SQL"); });
    expect(container.querySelector('[role="alert"]')).toBeNull();
    expect(container.textContent).toContain("SQL copiada");
  });

  it("reports an unavailable clipboard and hides copy for empty SQL", async () => {
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: undefined });
    render([recent, { ...old, sql: "" }, { ...old, id: "blank", sql: "  \n" }]);
    expect(Array.from(container.querySelectorAll("button"))
      .filter((button) => button.textContent?.trim() === "Copiar SQL")).toHaveLength(1);
    await act(async () => { click("Copiar SQL"); });
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("Não foi possível copiar a SQL");
    expect(container.textContent).toContain("3 de 3 consultas");
  });
});

describe("QueryHistoryPanel JSON export", () => {
  function readBlob(blob: Blob) {
    return new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = () => reject(reader.error);
      reader.readAsText(blob);
    });
  }

  function mockDownload() {
    const createObjectURL = vi.fn((_blob: Blob | MediaSource) => "blob:history");
    const revokeObjectURL = vi.fn();
    const BrowserURL = class extends URL {};
    Object.defineProperties(BrowserURL, {
      createObjectURL: { value: createObjectURL },
      revokeObjectURL: { value: revokeObjectURL }
    });
    vi.stubGlobal("URL", BrowserURL);
    const download = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      expect(this.isConnected).toBe(true);
      expect(this.href).toBe("blob:history");
      expect(this.download).toBe("historico-consultas.json");
    });
    return { createObjectURL, revokeObjectURL, download };
  }

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("downloads all loaded records as readable JSON even when search and period hide them", async () => {
    const { createObjectURL, revokeObjectURL, download } = mockDownload();
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const saved = JSON.stringify([recent, old]);
    localStorage.setItem("ducklake:query-history:test-user", saved);
    const calls = render();
    search("despesas");
    const select = container.querySelector("select")!;
    act(() => { select.value = "7"; select.dispatchEvent(new Event("change", { bubbles: true })); });
    expect(container.textContent).toContain("0 de 2 consultas");
    click("Baixar histórico em JSON");

    expect(createObjectURL).toHaveBeenCalledOnce();
    const blob = createObjectURL.mock.calls[0][0] as Blob;
    expect(blob.type).toBe("application/json;charset=utf-8");
    const text = await readBlob(blob);
    expect(text).toBe(JSON.stringify([recent, old], null, 2));
    expect(JSON.parse(text)).toEqual([recent, old]);
    expect(download).toHaveBeenCalledOnce();
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:history");
    expect(document.querySelector('a[download="historico-consultas.json"]')).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
    expect(calls.onSelectItem).not.toHaveBeenCalled();
    expect(calls.onRemoveItem).not.toHaveBeenCalled();
    expect(calls.onClearHistory).not.toHaveBeenCalled();
    expect(localStorage.getItem("ducklake:query-history:test-user")).toBe(saved);
  });

  it("exports only the policy-sanitized items passed to the panel, not raw local storage", async () => {
    const { createObjectURL } = mockDownload();
    localStorage.setItem("ducklake:query-history:test-user", JSON.stringify([recent]));
    const sanitized = sanitizeQueryHistoryForPolicy([recent], { canViewSql: false });
    render(sanitized);
    click("Baixar histórico em JSON");
    const text = await readBlob(createObjectURL.mock.calls[0][0] as Blob);
    expect(JSON.parse(text)).toEqual(sanitized);
    expect(text).not.toContain(recent.sql);
  });

  it("reports download failures, cleans up created links and allows retry without changing history", () => {
    const { createObjectURL, revokeObjectURL, download } = mockDownload();
    const saved = JSON.stringify([recent]);
    localStorage.setItem("ducklake:query-history:test-user", saved);
    const calls = render([recent]);

    createObjectURL.mockImplementationOnce(() => { throw new Error("unavailable"); });
    click("Baixar histórico em JSON");
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("Não foi possível baixar o histórico");
    expect(revokeObjectURL).not.toHaveBeenCalled();
    expect(download).not.toHaveBeenCalled();

    download.mockImplementationOnce(() => { throw new Error("download blocked"); });
    click("Baixar histórico em JSON");
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("Não foi possível baixar o histórico");
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:history");
    expect(document.querySelector('a[download="historico-consultas.json"]')).toBeNull();

    click("Baixar histórico em JSON");
    expect(container.querySelector('[role="alert"]')).toBeNull();
    expect(download).toHaveBeenCalledTimes(2);
    expect(revokeObjectURL).toHaveBeenCalledTimes(2);
    expect(document.querySelector('a[download="historico-consultas.json"]')).toBeNull();
    expect(localStorage.getItem("ducklake:query-history:test-user")).toBe(saved);
    expect(calls.onSelectItem).not.toHaveBeenCalled();
    expect(calls.onRemoveItem).not.toHaveBeenCalled();
    expect(calls.onClearHistory).not.toHaveBeenCalled();
  });

  it("disables export for empty history and describes the sensitive contents", () => {
    const { createObjectURL, download } = mockDownload();
    render([]);
    const button = Array.from(container.querySelectorAll("button"))
      .find((item) => item.textContent?.trim() === "Baixar histórico em JSON")!;
    expect(button.disabled).toBe(true);
    const description = document.getElementById(button.getAttribute("aria-describedby")!);
    expect(description?.textContent).toContain("pode conter perguntas e SQL");
    act(() => button.click());
    expect(createObjectURL).not.toHaveBeenCalled();
    expect(download).not.toHaveBeenCalled();
  });
});
