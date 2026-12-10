import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Home from "@/app/page";

vi.mock("@/components/SqlEditor", () => ({
  SqlEditor: ({ sql }: { sql: string }) => <div data-testid="sql">{sql}</div>
}));

const historyItem = {
  id: "saved",
  pergunta: "Pergunta salva",
  sql: "SELECT saved",
  agent_version: "v1",
  detected_intent: "saved",
  validation_status: "aprovado",
  created_at: "2024-01-01T00:00:00Z",
  executed_watson: false
};

function response(data: unknown) {
  return { ok: true, json: async () => data } as Response;
}

function generation(sql: string) {
  return response({ success: true, sql, agent_version: "v1", detected_intent: "test", validation_status: "aprovado" });
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

let container: HTMLDivElement;
let root: Root;

function click(label: string) {
  const button = Array.from(container.querySelectorAll("button")).find((item) => item.textContent?.trim() === label);
  expect(button, `button ${label}`).toBeTruthy();
  expect(button!.disabled).toBe(false);
  act(() => button!.click());
}

function setQuestion(value: string) {
  const textarea = container.querySelector<HTMLTextAreaElement>('textarea[aria-label="Pergunta em linguagem natural"]')!;
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
  act(() => {
    setter.call(textarea, value);
    textarea.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

beforeEach(() => {
  window.localStorage.clear();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("pending SQL generation and workspace changes", () => {
  it.each(["clear", "history"] as const)("ignores a previous response after %s and accepts a new generation", async (action) => {
    const oldRequest = deferred<Response>();
    const newRequest = deferred<Response>();
    let generationCount = 0;
    vi.stubGlobal("fetch", vi.fn((input: RequestInfo | URL) => {
      switch (String(input)) {
        case "/api/auth/session": return Promise.resolve(response({ authenticated: true, user: { id: "user-1" } }));
        case "/api/account/policy": return Promise.resolve(response({ success: true, policy: {
          can_generate_sql: true, can_execute_sql: true, can_view_sql: true, can_view_own_runs: true
        } }));
        case "/api/history/runs": return Promise.resolve(response({ items: [historyItem] }));
        case "/api/generate-sql": return ++generationCount === 1 ? oldRequest.promise : newRequest.promise;
        default: throw new Error(`Unexpected fetch: ${String(input)}`);
      }
    }));

    await act(async () => { root.render(<Home />); });
    setQuestion("Pergunta antiga");
    click("Gerar SQL");
    expect(container.textContent).toContain("Gerando...");

    // The header's reset is distinct from the history panel's own "Limpar" button.
    if (action === "clear") click("Limpar");
    else click("Recarregar");

    const question = container.querySelector<HTMLTextAreaElement>('textarea[aria-label="Pergunta em linguagem natural"]')!;
    expect(question.value).toBe(action === "clear" ? "" : "Pergunta salva");
    expect(container.querySelector('[data-testid="sql"]')?.textContent ?? "").toBe(action === "clear" ? "" : "SELECT saved");

    await act(async () => { oldRequest.resolve(generation("SELECT obsolete")); await oldRequest.promise; });
    expect(question.value).toBe(action === "clear" ? "" : "Pergunta salva");
    expect(container.querySelector('[data-testid="sql"]')?.textContent ?? "").toBe(action === "clear" ? "" : "SELECT saved");
    expect(container.textContent).not.toContain("SELECT obsolete");

    setQuestion("Pergunta nova");
    click("Gerar SQL");
    await act(async () => { newRequest.resolve(generation("SELECT current")); await newRequest.promise; });
    expect(container.querySelector('[data-testid="sql"]')?.textContent).toBe("SELECT current");
  });

  it("does not restore an old error after clearing", async () => {
    const request = deferred<Response>();
    vi.stubGlobal("fetch", vi.fn((input: RequestInfo | URL) => {
      switch (String(input)) {
        case "/api/auth/session": return Promise.resolve(response({ authenticated: true, user: { id: "user-1" } }));
        case "/api/account/policy": return Promise.resolve(response({ success: true, policy: {
          can_generate_sql: true, can_execute_sql: true, can_view_sql: true, can_view_own_runs: true
        } }));
        case "/api/history/runs": return Promise.resolve(response({ items: [] }));
        case "/api/generate-sql": return request.promise;
        default: throw new Error(`Unexpected fetch: ${String(input)}`);
      }
    }));
    await act(async () => { root.render(<Home />); });
    setQuestion("Pergunta antiga");
    click("Gerar SQL");
    click("Limpar");
    await act(async () => { request.reject(new Error("erro obsoleto")); await request.promise.catch(() => undefined); });
    expect(container.textContent).not.toContain("erro obsoleto");
    expect(container.querySelector<HTMLTextAreaElement>('textarea[aria-label="Pergunta em linguagem natural"]')?.value).toBe("");
  });
});
