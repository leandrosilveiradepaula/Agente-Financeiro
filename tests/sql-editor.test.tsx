import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SqlEditor } from "@/components/SqlEditor";

vi.mock("@monaco-editor/react", () => ({ default: () => <div>Editor</div> }));

const sql = "SELECT 1";
const errorMessage = "Não foi possível copiar a SQL. Selecione o texto e copie manualmente.";
let container: HTMLDivElement;
let root: Root;
let clipboardDescriptor: PropertyDescriptor | undefined;

function deferred() {
  let resolve!: () => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<void>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

function renderEditor(canCopy = true, value = sql) {
  act(() => root.render(<SqlEditor sql={value} canCopy={canCopy} onSqlChange={() => undefined} />));
  return container.querySelector("button")!;
}

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  clipboardDescriptor = Object.getOwnPropertyDescriptor(navigator, "clipboard");
  vi.useFakeTimers();
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  if (clipboardDescriptor) {
    Object.defineProperty(navigator, "clipboard", clipboardDescriptor);
  } else {
    Reflect.deleteProperty(navigator, "clipboard");
  }
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function mockClipboard(writeText: () => Promise<void>) {
  const mock = vi.fn(writeText);
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: mock } });
  return mock;
}

describe("SqlEditor copy feedback", () => {
  it("clears a previous success immediately and shows only the error if the next copy fails", async () => {
    const second = deferred();
    const writeText = mockClipboard(() => Promise.resolve());
    writeText.mockImplementationOnce(() => Promise.resolve()).mockImplementationOnce(() => second.promise);
    const button = renderEditor();

    await act(async () => { button.click(); });
    expect(writeText).toHaveBeenCalledWith(sql);
    expect(button.textContent).toContain("Copiado");

    act(() => button.click());
    expect(button.textContent).toContain("Copiar SQL");
    expect(button.textContent).not.toContain("Copiado");
    expect(button.disabled).toBe(true);
    await act(async () => { second.reject(new Error("clipboard unavailable")); });
    expect(container.textContent).toContain(errorMessage);
    expect(button.textContent).not.toContain("Copiado");
    expect(button.disabled).toBe(false);

    await act(async () => { button.click(); });
    expect(container.textContent).not.toContain(errorMessage);
    expect(button.textContent).toContain("Copiado");
  });

  it("prevents concurrent copies even before the disabled state is rendered", async () => {
    const request = deferred();
    const writeText = mockClipboard(() => request.promise);
    const button = renderEditor();

    act(() => {
      button.click();
      button.click();
    });
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(button.disabled).toBe(true);
    act(() => button.click());
    expect(writeText).toHaveBeenCalledTimes(1);

    await act(async () => { request.resolve(); });
    expect(button.disabled).toBe(false);
    expect(button.textContent).toContain("Copiado");
  });

  it("keeps the latest success for its full duration instead of using an earlier timer", async () => {
    const writeText = mockClipboard(() => Promise.resolve());
    const button = renderEditor();

    await act(async () => { button.click(); });
    act(() => { vi.advanceTimersByTime(1000); });
    await act(async () => { button.click(); });
    expect(writeText).toHaveBeenCalledTimes(2);
    act(() => { vi.advanceTimersByTime(800); });
    expect(button.textContent).toContain("Copiado");
    act(() => { vi.advanceTimersByTime(999); });
    expect(button.textContent).toContain("Copiado");
    act(() => { vi.advanceTimersByTime(1); });
    expect(button.textContent).toContain("Copiar SQL");
  });

  it("keeps copying unavailable for empty SQL or when permission is denied", () => {
    const writeText = mockClipboard(() => Promise.resolve());
    const button = renderEditor(false);
    expect(button.disabled).toBe(true);
    act(() => button.click());
    renderEditor(true, "  ");
    expect(button.disabled).toBe(true);
    act(() => button.click());
    expect(writeText).not.toHaveBeenCalled();
  });

  it("does not schedule feedback when a pending copy settles after unmount", async () => {
    const request = deferred();
    mockClipboard(() => request.promise);
    const button = renderEditor();
    act(() => button.click());
    act(() => root.unmount());
    await act(async () => { request.resolve(); });
    expect(vi.getTimerCount()).toBe(0);
  });
});
