import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { ErrorMessage } from "@/components/ErrorMessage";

let root: Root | null = null;
let container: HTMLDivElement | null = null;

afterEach(() => {
  if (root) act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
});

function renderError(message: string) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root?.render(<ErrorMessage message={message} />));
  return container;
}

describe("ErrorMessage", () => {
  it.each([
    {
      input: "JSON inválido. Verifique o conteúdo colado.",
      message: "JSON inválido. Verifique o conteúdo colado.",
      guidance: "Revise o conteúdo colado e tente carregar novamente."
    },
    {
      input: "TypeError: private service details",
      message: "Não foi possível concluir esta etapa.",
      guidance: "Tente novamente ou revise a pergunta."
    }
  ])("announces the message and guidance for $input", ({ input, message, guidance }) => {
    const element = renderError(input);
    const alerts = element.querySelectorAll('[role="alert"]');
    expect(alerts).toHaveLength(1);
    const lines = alerts[0].querySelectorAll("p");
    expect(lines).toHaveLength(2);
    expect(lines[0].textContent).toBe(message);
    expect(lines[1].textContent).toBe(guidance);
    expect(alerts[0].querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
    if (input !== message) expect(alerts[0].textContent).not.toContain(input);
  });

  it("shows a separate actionable line for a manual result validation error", () => {
    const element = renderError("JSON inválido. Verifique o conteúdo colado.");
    const lines = element.querySelectorAll("p");
    expect(lines).toHaveLength(2);
    expect(lines[0].textContent).toBe("JSON inválido. Verifique o conteúdo colado.");
    expect(lines[1].textContent).toBe("Revise o conteúdo colado e tente carregar novamente.");
    expect(lines[1].hidden).toBe(false);
  });

  it("keeps the permission explanation and suggests requesting access", () => {
    const element = renderError("Seu perfil não possui permissão para executar consultas.");
    expect(element.textContent).toContain("Seu perfil não possui permissão para executar consultas.");
    expect(element.textContent).toContain("Solicite acesso ao responsável pelo seu perfil.");
  });

  it("preserves the manual alternative when automatic execution is unavailable", () => {
    const element = renderError("Execução automática ainda não configurada. Use o modo manual para colar o retorno do Watson.");
    expect(element.textContent).toContain("Use a aba de retorno manual para carregar o resultado.");
  });

  it.each([
    "TypeError: fetch failed at /srv/app/private.ts:23",
    "Erro ao executar: SELECT * FROM contas; trace id abc123",
    "JSON inválido. Verifique o conteúdo colado. stack trace secreto",
    "toString"
  ])("hides untrusted details and gives generic guidance for %s", (message) => {
    const element = renderError(message);
    expect(element.textContent).toBe("Não foi possível concluir esta etapa.Tente novamente ou revise a pergunta.");
    expect(element.textContent).not.toContain(message);
  });

  it("updates the guidance when the error changes", () => {
    const element = renderError("JSON inválido. Verifique o conteúdo colado.");
    const alert = element.querySelector('[role="alert"]');
    expect(alert).not.toBeNull();
    act(() => root?.render(<ErrorMessage message="falha desconhecida" />));
    expect(element.querySelector('[role="alert"]')).toBe(alert);
    expect(alert?.textContent).toBe("Não foi possível concluir esta etapa.Tente novamente ou revise a pergunta.");
    expect(element.textContent).toContain("Tente novamente ou revise a pergunta.");
    expect(element.textContent).not.toContain("conteúdo colado");
  });
});
