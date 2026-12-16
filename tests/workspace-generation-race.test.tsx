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
  it("uses the generation flow for the shortcut only with a non-empty question and no pending request", async () => {
    const request = deferred<Response>();
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      switch (String(input)) {
        case "/api/auth/session": return Promise.resolve(response({ authenticated: true, user: { id: "user-1" } }));
        case "/api/account/policy": return Promise.resolve(response({ success: true, policy: {
          can_generate_sql: true, can_execute_sql: true, can_view_sql: true, can_view_own_runs: true
        } }));
        case "/api/history/runs": return Promise.resolve(response({ items: [] }));
        case "/api/generate-sql": return request.promise;
        default: throw new Error(`Unexpected fetch: ${String(input)}`);
      }
    });
    vi.stubGlobal("fetch", fetchMock);
    await act(async () => { root.render(<Home />); });

    const input = container.querySelector<HTMLTextAreaElement>('textarea[aria-label="Pergunta em linguagem natural"]')!;
    function shortcut(modifier: "ctrlKey" | "metaKey") {
      act(() => { input.dispatchEvent(new KeyboardEvent("keydown", {
        key: "Enter", [modifier]: true, bubbles: true, cancelable: true
      })); });
    }
    const generationCalls = () => fetchMock.mock.calls.filter(([url]) => String(url) === "/api/generate-sql");

    shortcut("ctrlKey");
    setQuestion("   ");
    shortcut("metaKey");
    expect(generationCalls()).toHaveLength(0);

    setQuestion("Resultado mensal");
    shortcut("ctrlKey");
    expect(generationCalls()).toHaveLength(1);
    expect(container.textContent).toContain("Gerando...");
    shortcut("metaKey");
    expect(generationCalls()).toHaveLength(1);

    await act(async () => { request.resolve(generation("SELECT current")); await request.promise; });
    expect(container.querySelector('[data-testid="sql"]')?.textContent).toBe("SELECT current");
  });

  it("shows and clears the incomplete-result warning as manual results change", async () => {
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
    await act(async () => { root.render(<Home />); });
    click("Colar retorno Watson");
    const input = container.querySelector<HTMLTextAreaElement>('textarea[aria-label="JSON retornado pelo Watson"]')!;
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
    function load(rowCount: number) {
      act(() => {
        setter.call(input, JSON.stringify({ columns: ["valor"], rows: [{ valor: 42 }], row_count: rowCount }));
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
      click("Carregar Resultado");
    }

    load(33);
    expect(container.textContent).toContain("1 de 33 linhas informadas foram carregadas");
    expect(container.querySelector("table tbody")?.textContent).toContain("42");
    load(1);
    expect(container.textContent).not.toContain("Resultado parcial:");
    expect(container.querySelector("table tbody")?.textContent).toContain("42");
  });

  it("resets table controls when a different manual result is loaded", async () => {
    vi.stubGlobal("fetch", vi.fn((input: RequestInfo | URL) => {
      switch (String(input)) {
        case "/api/auth/session": return Promise.resolve(response({ authenticated: true, user: { id: "user-1" } }));
        case "/api/account/policy": return Promise.resolve(response({ success: true, policy: {
          can_generate_sql: true, can_execute_sql: true, can_view_sql: true, can_view_own_runs: true
        } }));
        case "/api/history/runs": return Promise.resolve(response({ items: [] }));
        case "/api/generate-sql": return Promise.resolve(generation("SELECT current"));
        default: throw new Error(`Unexpected fetch: ${String(input)}`);
      }
    }));

    await act(async () => { root.render(<Home />); });
    setQuestion("Pergunta");
    await act(async () => { click("Gerar SQL"); });
    click("Colar retorno Watson");
    const jsonInput = container.querySelector<HTMLTextAreaElement>('textarea[aria-label="JSON retornado pelo Watson"]')!;
    const setText = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
    function setJson(data: unknown) {
      act(() => {
        setText.call(jsonInput, JSON.stringify(data));
        jsonInput.dispatchEvent(new Event("input", { bubbles: true }));
      });
    }
    setJson({ columns: ["nome", "valor"], data: [{ nome: "Alfa", valor: 1 }] });
    click("Carregar Resultado");
    const filter = container.querySelector<HTMLInputElement>('input[aria-label="Filtrar resultados"]')!;
    const setFilter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    act(() => {
      setFilter.call(filter, "Alfa");
      filter.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const boxes = container.querySelectorAll<HTMLInputElement>("fieldset input[type=checkbox]");
    act(() => boxes[1].click());
    expect(container.querySelectorAll("table th")).toHaveLength(1);

    setJson({ columns: ["nome", "valor"], data: [{ nome: "Beta", valor: 2 }] });
    // Editing the JSON alone must not reset controls for the current result.
    expect(container.querySelector<HTMLInputElement>('input[aria-label="Filtrar resultados"]')!.value).toBe("Alfa");
    click("Carregar Resultado");
    expect(container.querySelector<HTMLInputElement>('input[aria-label="Filtrar resultados"]')!.value).toBe("");
    expect(Array.from(container.querySelectorAll("table th"), (header) => header.textContent)).toEqual(["nome", "valor"]);
    expect(container.querySelector("table tbody")?.textContent).toContain("Beta");
  });

  it.each(["success", "failure"] as const)(
    "waits for generation %s before loading a manual result",
    async (outcome) => {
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
      setQuestion("Pergunta nova");
      click("Gerar SQL");
      click("Colar retorno Watson");
      const textarea = container.querySelector<HTMLTextAreaElement>('textarea[aria-label="JSON retornado pelo Watson"]')!;
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
      const json = JSON.stringify({ query_id: "manual-current", columns: ["valor"], data: [{ valor: 42 }] });
      act(() => {
        setter.call(textarea, json);
        textarea.dispatchEvent(new Event("input", { bubbles: true }));
      });
      const loadButton = Array.from(container.querySelectorAll("button"))
        .find((item) => item.textContent?.trim() === "Carregar Resultado")!;
      expect(loadButton.disabled).toBe(true);
      expect(container.textContent).toContain("Aguarde a geração da SQL terminar");
      act(() => loadButton.click());
      expect(Array.from(container.querySelectorAll("p")).some((item) => item.textContent === "Query ID")).toBe(false);

      await act(async () => {
        if (outcome === "success") request.resolve(generation("SELECT current"));
        else request.reject(new Error("geração falhou"));
        await request.promise.catch(() => undefined);
      });
      expect(textarea.value).toBe(json);
      expect(loadButton.disabled).toBe(false);
      click("Carregar Resultado");
      const queryLabel = Array.from(container.querySelectorAll("p")).find((item) => item.textContent === "Query ID");
      expect(queryLabel?.parentElement?.textContent).toContain("manual-current");
    }
  );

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

describe("pending Watson execution and workspace changes", () => {
  it.each([
    { error: "Informe a pergunta original para executar no Watson.", shown: "Informe a pergunta original para executar no Watson." },
    { error: "detalhes internos do serviço", shown: "Não foi possível concluir esta etapa." }
  ])("shows a safe error for an HTTP failure instead of reporting missing configuration", async ({ error, shown }) => {
    vi.stubGlobal("fetch", vi.fn((input: RequestInfo | URL) => {
      switch (String(input)) {
        case "/api/auth/session": return Promise.resolve(response({ authenticated: true, user: { id: "user-1" } }));
        case "/api/account/policy": return Promise.resolve(response({ success: true, policy: {
          can_generate_sql: true, can_execute_sql: true, can_view_sql: true, can_view_own_runs: true
        } }));
        case "/api/history/runs": return Promise.resolve(response({ items: [] }));
        case "/api/generate-sql": return Promise.resolve(generation("SELECT current"));
        case "/api/execute-watson": return Promise.resolve({ ok: false, json: async () => ({ success: false, error_message: error }) } as Response);
        default: throw new Error(`Unexpected fetch: ${String(input)}`);
      }
    }));
    await act(async () => { root.render(<Home />); });
    setQuestion("Pergunta original");
    await act(async () => { click("Gerar SQL"); });
    setQuestion("");
    const execute = Array.from(container.querySelectorAll("button"))
      .filter((item) => item.textContent?.trim() === "Executar no Watson").at(-1)!;
    expect(execute.disabled).toBe(false);
    await act(async () => { execute.click(); });
    expect(container.textContent).toContain(shown);
    expect(container.textContent).not.toContain("Execução automática ainda não configurada");
    expect(container.textContent).not.toContain("detalhes internos do serviço");
    expect(container.textContent).not.toContain("Executando...");
  });

  it.each(["clear", "history", "generation", "manual"] as const)(
    "ignores an obsolete result after %s",
    async (action) => {
      const oldRequest = deferred<Response>();
      let generationCount = 0;
      vi.stubGlobal("fetch", vi.fn((input: RequestInfo | URL) => {
        switch (String(input)) {
          case "/api/auth/session": return Promise.resolve(response({ authenticated: true, user: { id: "user-1" } }));
          case "/api/account/policy": return Promise.resolve(response({ success: true, policy: {
            can_generate_sql: true, can_execute_sql: true, can_view_sql: true, can_view_own_runs: true
          } }));
          case "/api/history/runs": return Promise.resolve(response({ items: [historyItem] }));
          case "/api/generate-sql": return Promise.resolve(generation(++generationCount === 1 ? "SELECT old" : "SELECT new"));
          case "/api/execute-watson": return oldRequest.promise;
          default: throw new Error(`Unexpected fetch: ${String(input)}`);
        }
      }));

      await act(async () => { root.render(<Home />); });
      setQuestion("Pergunta antiga");
      await act(async () => { click("Gerar SQL"); });
      // The result-mode tab has the same label as the execution button.
      const execute = Array.from(container.querySelectorAll("button"))
        .filter((item) => item.textContent?.trim() === "Executar no Watson").at(-1)!;
      expect(execute.disabled).toBe(false);
      act(() => execute.click());
      expect(container.textContent).toContain("Executando...");

      if (action === "clear") click("Limpar");
      if (action === "history") click("Recarregar");
      if (action === "generation") {
        setQuestion("Pergunta nova");
        await act(async () => { click("Gerar SQL"); });
        expect(container.querySelector('[data-testid="sql"]')?.textContent).toBe("SELECT new");
      }
      if (action === "manual") {
        click("Colar retorno Watson");
        const textarea = container.querySelector<HTMLTextAreaElement>('textarea[aria-label="JSON retornado pelo Watson"]')!;
        const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
        act(() => {
          setter.call(textarea, JSON.stringify({ query_id: "manual-current", columns: ["valor"], data: [] }));
          textarea.dispatchEvent(new Event("input", { bubbles: true }));
        });
        click("Carregar Resultado");
        expect(container.textContent).toContain("manual-current");
      }

      const historyBefore = window.localStorage.getItem("ducklake:query-history:user-1");
      await act(async () => {
        oldRequest.resolve(response({ success: true, query_id: "obsolete-result", columns: ["valor"], data: [{ valor: 42 }], row_count: 1 }));
        await oldRequest.promise;
      });
      expect(container.textContent).not.toContain("obsolete-result");
      expect(window.localStorage.getItem("ducklake:query-history:user-1")).toBe(historyBefore);
      if (action === "manual") expect(container.textContent).toContain("manual-current");
      if (action === "generation") expect(container.querySelector('[data-testid="sql"]')?.textContent).toBe("SELECT new");
    }
  );

  it("keeps a newer execution loading until its own result arrives", async () => {
    const oldRequest = deferred<Response>();
    const newRequest = deferred<Response>();
    let executionCount = 0;
    vi.stubGlobal("fetch", vi.fn((input: RequestInfo | URL) => {
      switch (String(input)) {
        case "/api/auth/session": return Promise.resolve(response({ authenticated: true, user: { id: "user-1" } }));
        case "/api/account/policy": return Promise.resolve(response({ success: true, policy: {
          can_generate_sql: true, can_execute_sql: true, can_view_sql: true, can_view_own_runs: true
        } }));
        case "/api/history/runs": return Promise.resolve(response({ items: [] }));
        case "/api/generate-sql": return Promise.resolve(generation("SELECT current"));
        case "/api/execute-watson": return ++executionCount === 1 ? oldRequest.promise : newRequest.promise;
        default: throw new Error(`Unexpected fetch: ${String(input)}`);
      }
    }));
    const execute = () => {
      const button = Array.from(container.querySelectorAll("button"))
        .filter((item) => item.textContent?.trim() === "Executar no Watson").at(-1)!;
      expect(button.disabled).toBe(false);
      act(() => button.click());
    };
    await act(async () => { root.render(<Home />); });
    setQuestion("Pergunta antiga");
    await act(async () => { click("Gerar SQL"); });
    execute();
    setQuestion("Pergunta nova");
    await act(async () => { click("Gerar SQL"); });
    execute();
    await act(async () => {
      oldRequest.resolve(response({ success: true, query_id: "obsolete-result", columns: [], data: [] }));
      await oldRequest.promise;
    });
    expect(container.textContent).toContain("Executando...");
    expect(container.textContent).not.toContain("obsolete-result");
    await act(async () => {
      newRequest.resolve(response({ success: true, query_id: "current-result", columns: [], data: [], row_count: 0 }));
      await newRequest.promise;
    });
    expect(container.textContent).toContain("current-result");
    expect(container.textContent).not.toContain("Executando...");
  });

  it("ignores a rejected old execution after clearing", async () => {
    const oldRequest = deferred<Response>();
    vi.stubGlobal("fetch", vi.fn((input: RequestInfo | URL) => {
      switch (String(input)) {
        case "/api/auth/session": return Promise.resolve(response({ authenticated: true, user: { id: "user-1" } }));
        case "/api/account/policy": return Promise.resolve(response({ success: true, policy: {
          can_generate_sql: true, can_execute_sql: true, can_view_sql: true, can_view_own_runs: true
        } }));
        case "/api/history/runs": return Promise.resolve(response({ items: [] }));
        case "/api/generate-sql": return Promise.resolve(generation("SELECT old"));
        case "/api/execute-watson": return oldRequest.promise;
        default: throw new Error(`Unexpected fetch: ${String(input)}`);
      }
    }));
    await act(async () => { root.render(<Home />); });
    setQuestion("Pergunta antiga");
    await act(async () => { click("Gerar SQL"); });
    const execute = Array.from(container.querySelectorAll("button"))
      .filter((item) => item.textContent?.trim() === "Executar no Watson").at(-1)!;
    act(() => execute.click());
    click("Limpar");
    await act(async () => { oldRequest.reject(new Error("erro obsoleto")); await oldRequest.promise.catch(() => undefined); });
    expect(container.textContent).not.toContain("Execução automática ainda não configurada");
    expect(container.textContent).not.toContain("erro obsoleto");
  });
});

describe("clearing the question", () => {
  it("does not cancel a pending generation or change its saved question", async () => {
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
    setQuestion("Pergunta em andamento");
    click("Gerar SQL");
    click("Limpar pergunta");
    expect(container.querySelector<HTMLTextAreaElement>('textarea[aria-label="Pergunta em linguagem natural"]')!.value).toBe("");
    await act(async () => { request.resolve(generation("SELECT pending")); await request.promise; });
    expect(container.querySelector('[data-testid="sql"]')?.textContent).toBe("SELECT pending");
    expect(window.localStorage.getItem("ducklake:query-history:user-1")).toContain("Pergunta em andamento");
  });

  it("keeps the current SQL, manual result and query history without another request", async () => {
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      switch (String(input)) {
        case "/api/auth/session": return Promise.resolve(response({ authenticated: true, user: { id: "user-1" } }));
        case "/api/account/policy": return Promise.resolve(response({ success: true, policy: {
          can_generate_sql: true, can_execute_sql: true, can_view_sql: true, can_view_own_runs: true
        } }));
        case "/api/history/runs": return Promise.resolve(response({ items: [] }));
        case "/api/generate-sql": return Promise.resolve(generation("SELECT current"));
        default: throw new Error(`Unexpected fetch: ${String(input)}`);
      }
    });
    vi.stubGlobal("fetch", fetchMock);
    await act(async () => { root.render(<Home />); });
    setQuestion("Pergunta salva no histórico");
    await act(async () => { click("Gerar SQL"); });
    click("Colar retorno Watson");
    const jsonInput = container.querySelector<HTMLTextAreaElement>('textarea[aria-label="JSON retornado pelo Watson"]')!;
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
    act(() => {
      setter.call(jsonInput, JSON.stringify({ columns: ["nome"], data: [{ nome: "Alfa" }] }));
      jsonInput.dispatchEvent(new Event("input", { bubbles: true }));
    });
    click("Carregar Resultado");
    const history = window.localStorage.getItem("ducklake:query-history:user-1");
    expect(history).toContain("Pergunta salva no histórico");
    expect(container.querySelector("table tbody")?.textContent).toContain("Alfa");
    const requestCount = fetchMock.mock.calls.length;

    click("Limpar pergunta");

    const question = container.querySelector<HTMLTextAreaElement>('textarea[aria-label="Pergunta em linguagem natural"]')!;
    expect(question.value).toBe("");
    expect(document.activeElement).toBe(question);
    expect(container.querySelector('[data-testid="sql"]')?.textContent).toBe("SELECT current");
    expect(container.querySelector("table tbody")?.textContent).toContain("Alfa");
    expect(container.textContent).toContain("Pergunta salva no histórico");
    expect(window.localStorage.getItem("ducklake:query-history:user-1")).toBe(history);
    expect(fetchMock).toHaveBeenCalledTimes(requestCount);
  });
});
