import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AccordionSection } from "@/components/AccordionSection";

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function expectClosed(button: HTMLButtonElement, content: string) {
  expect(button.getAttribute("aria-expanded")).toBe("false");
  expect(button.hasAttribute("aria-controls")).toBe(false);
  expect(container.textContent).not.toContain(content);
}

function expectOpen(button: HTMLButtonElement, content: string) {
  expect(button.getAttribute("aria-expanded")).toBe("true");
  const id = button.getAttribute("aria-controls");
  expect(id).toBeTruthy();
  const panel = document.getElementById(id!);
  expect(panel).not.toBeNull();
  expect(panel?.textContent).toBe(content);
  expect(button.parentElement?.contains(panel)).toBe(true);
  return id!;
}

describe("AccordionSection", () => {
  it("associates the content only while open and keeps the identifier on reopening", () => {
    act(() => root.render(<AccordionSection title="Detalhes">Conteúdo</AccordionSection>));
    const button = container.querySelector("button")!;
    expectClosed(button, "Conteúdo");

    act(() => button.click());
    const id = expectOpen(button, "Conteúdo");
    act(() => button.click());
    expectClosed(button, "Conteúdo");
    expect(document.getElementById(id)).toBeNull();
    act(() => button.click());
    expect(expectOpen(button, "Conteúdo")).toBe(id);
  });

  it("starts open with defaultOpen and updates the association when toggled", () => {
    act(() => root.render(<AccordionSection title="Resumo" defaultOpen>Resumo completo</AccordionSection>));
    const button = container.querySelector("button")!;
    const id = expectOpen(button, "Resumo completo");
    act(() => button.click());
    expectClosed(button, "Resumo completo");
    expect(document.getElementById(id)).toBeNull();
    act(() => button.click());
    expect(expectOpen(button, "Resumo completo")).toBe(id);
  });

  it("assigns distinct content identifiers to independent accordions", () => {
    act(() => root.render(<>
      <AccordionSection title="Primeiro" defaultOpen>Conteúdo um</AccordionSection>
      <AccordionSection title="Segundo">Conteúdo dois</AccordionSection>
    </>));
    const [first, second] = container.querySelectorAll("button");
    const firstId = expectOpen(first, "Conteúdo um");
    expectClosed(second, "Conteúdo dois");

    act(() => second.click());
    const secondId = expectOpen(second, "Conteúdo dois");
    expect(secondId).not.toBe(firstId);
    expect(expectOpen(first, "Conteúdo um")).toBe(firstId);
    act(() => first.click());
    expectClosed(first, "Conteúdo um");
    expect(document.getElementById(firstId)).toBeNull();
    expect(expectOpen(second, "Conteúdo dois")).toBe(secondId);
  });
});
