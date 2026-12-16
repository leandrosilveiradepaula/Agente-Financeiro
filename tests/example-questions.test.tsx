import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Home from "@/app/page";
import { ExampleQuestions } from "@/components/ExampleQuestions";

vi.mock("@/components/SqlEditor", () => ({
  SqlEditor: ({ sql }: { sql: string }) => <div data-testid="sql">{sql}</div>
}));

function response(data: unknown) {
  return { ok: true, json: async () => data } as Response;
}

let container: HTMLDivElement;
let root: Root;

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

describe("example questions", () => {
  it("fills and focuses the real question field without generating until explicitly requested", async () => {
    const fetchMock = vi.fn((input: RequestInfo | URL, _init?: RequestInit) => {
      switch (String(input)) {
        case "/api/auth/session": return Promise.resolve(response({ authenticated: true, user: { id: "user-1" } }));
        case "/api/account/policy": return Promise.resolve(response({ success: true, policy: {
          can_generate_sql: true, can_execute_sql: true, can_view_sql: true, can_view_own_runs: true
        } }));
        case "/api/history/runs": return Promise.resolve(response({ items: [] }));
        case "/api/generate-sql": return Promise.resolve(response({
          success: true, sql: "SELECT mocked", agent_version: "v1", detected_intent: "test", validation_status: "aprovado"
        }));
        default: throw new Error(`Unexpected fetch: ${String(input)}`);
      }
    });
    vi.stubGlobal("fetch", fetchMock);
    await act(async () => { root.render(<Home />); });

    const input = container.querySelector<HTMLTextAreaElement>('textarea[aria-label="Pergunta em linguagem natural"]')!;
    expect(input).toBeTruthy();
    expect(input.disabled).toBe(false);
    const section = Array.from(container.querySelectorAll("section"))
      .find((item) => item.querySelector("h2")?.textContent === "Perguntas padrão")!;
    expect(section).toBeTruthy();
    const examples = Array.from(section.querySelectorAll("button"));
    expect(examples).toHaveLength(5);
    const generationCalls = () => fetchMock.mock.calls.filter(([url]) => String(url) === "/api/generate-sql");

    for (const example of examples) {
      expect(example.type).toBe("button");
      act(() => { example.focus(); example.click(); });
      expect(input.value).toBe(example.textContent?.trim());
      expect(document.activeElement).toBe(input);
      expect(generationCalls()).toHaveLength(0);
    }

    const generate = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent?.trim() === "Gerar SQL")!;
    expect(generate.disabled).toBe(false);
    await act(async () => { generate.click(); });
    expect(generationCalls()).toHaveLength(1);
    expect(JSON.parse(generationCalls()[0][1]!.body as string).pergunta).toBe(input.value);
  });

  it("selects an example safely when the input is absent or disabled", () => {
    const onSelectQuestion = vi.fn();
    act(() => { root.render(<ExampleQuestions onSelectQuestion={onSelectQuestion} />); });
    const button = container.querySelector("button")!;
    act(() => { button.click(); });
    expect(onSelectQuestion).toHaveBeenCalledWith(button.textContent);

    const input = document.createElement("textarea");
    input.setAttribute("aria-label", "Pergunta em linguagem natural");
    input.disabled = true;
    container.prepend(input);
    act(() => { button.focus(); button.click(); });
    expect(document.activeElement).toBe(button);
    expect(onSelectQuestion).toHaveBeenCalledTimes(2);
    input.remove();
  });
});
