import React, { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { QuestionInput } from "@/components/QuestionInput";

let root: Root | null = null;
let container: HTMLDivElement | null = null;

afterEach(() => {
  if (root) act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
});

function renderInput(options: { question?: string; canSubmit?: boolean; isLoading?: boolean; disabled?: boolean } = {}) {
  const onSubmit = vi.fn();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root?.render(
    <QuestionInput
      question={options.question ?? "Resultado mensal"}
      canSubmit={options.canSubmit ?? true}
      isLoading={options.isLoading ?? false}
      disabled={options.disabled ?? false}
      useSqlCache={false}
      onQuestionChange={() => {}}
      onUseSqlCacheChange={() => {}}
      onSubmit={onSubmit}
    />
  ));
  return { input: container.querySelector("textarea")!, onSubmit };
}

describe("QuestionInput keyboard shortcut", () => {
  it.each(["ctrlKey", "metaKey"] as const)("submits with %s+Enter without inserting a newline", (modifier) => {
    const { input, onSubmit } = renderInput();
    const event = new KeyboardEvent("keydown", { key: "Enter", [modifier]: true, bubbles: true, cancelable: true });
    act(() => { input.dispatchEvent(event); });
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(event.defaultPrevented).toBe(true);
  });

  it.each(["ctrlKey", "metaKey"] as const)("does not submit %s+Enter during IME composition", (modifier) => {
    const { input, onSubmit } = renderInput();
    const composing = new KeyboardEvent("keydown", {
      key: "Enter", [modifier]: true, isComposing: true, bubbles: true, cancelable: true
    });
    act(() => { input.dispatchEvent(composing); });
    expect(onSubmit).not.toHaveBeenCalled();
    expect(composing.defaultPrevented).toBe(false);

    const completed = new KeyboardEvent("keydown", {
      key: "Enter", [modifier]: true, isComposing: false, bubbles: true, cancelable: true
    });
    act(() => { input.dispatchEvent(completed); });
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(completed.defaultPrevented).toBe(true);
  });

  it("does not submit a second time while generation is in progress", () => {
    const { input, onSubmit } = renderInput({ isLoading: true });
    const event = new KeyboardEvent("keydown", { key: "Enter", ctrlKey: true, bubbles: true, cancelable: true });
    act(() => { input.dispatchEvent(event); });
    expect(onSubmit).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
  });

  it("allows ordinary Enter when submission is available", () => {
    const { input, onSubmit } = renderInput();
    const event = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
    act(() => { input.dispatchEvent(event); });
    expect(onSubmit).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
  });

  it("does not submit an unavailable shortcut", () => {
    const { input, onSubmit } = renderInput({ canSubmit: false });
    const event = new KeyboardEvent("keydown", { key: "Enter", ctrlKey: true, bubbles: true, cancelable: true });
    act(() => { input.dispatchEvent(event); });
    expect(onSubmit).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
  });

  it.each(["", "   "])("does not submit an empty or whitespace-only question (%j)", (question) => {
    // The parent derives canSubmit from the trimmed question and its policy state.
    const { input, onSubmit } = renderInput({ question, canSubmit: false });
    const event = new KeyboardEvent("keydown", { key: "Enter", metaKey: true, bubbles: true, cancelable: true });
    act(() => { input.dispatchEvent(event); });
    expect(onSubmit).not.toHaveBeenCalled();
    expect(container!.querySelector("button")!.disabled).toBe(true);
  });

  it("does not submit when the input is disabled", () => {
    const { input, onSubmit } = renderInput({ disabled: true });
    const event = new KeyboardEvent("keydown", { key: "Enter", ctrlKey: true, bubbles: true, cancelable: true });
    act(() => { input.dispatchEvent(event); });
    expect(onSubmit).not.toHaveBeenCalled();
    expect(container!.querySelector("button")!.disabled).toBe(true);
  });

  it("shows the shortcut and associates the hint with the question field", () => {
    const { input } = renderInput();
    const hintId = input.getAttribute("aria-describedby");
    expect(hintId).toBeTruthy();
    const hint = document.getElementById(hintId!);
    expect(hint?.textContent).toContain("Ctrl+Enter");
    expect(hint?.textContent).toContain("Cmd+Enter");
    expect(hint?.hidden).toBe(false);
  });
});

describe("QuestionInput clear button", () => {
  it("appears for typed text including whitespace, clears only the question and restores focus", () => {
    const onSubmit = vi.fn();
    const onCacheChange = vi.fn();
    function ControlledInput() {
      const [question, setQuestion] = useState("");
      return <QuestionInput question={question} canSubmit={Boolean(question.trim())} isLoading={false}
        useSqlCache={true} onQuestionChange={setQuestion} onUseSqlCacheChange={onCacheChange} onSubmit={onSubmit} />;
    }
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => root?.render(<ControlledInput />));
    const input = container.querySelector("textarea")!;
    const clearButton = () => Array.from(container!.querySelectorAll("button"))
      .find((button) => button.textContent?.trim() === "Limpar pergunta");
    const setText = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
    expect(clearButton()).toBeUndefined();
    act(() => {
      setText.call(input, "   ");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(clearButton()).toBeDefined();
    act(() => {
      setText.call(input, "Resultado mensal");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const button = clearButton()!;
    expect(button.type).toBe("button");
    act(() => { button.focus(); button.click(); });
    expect(input.value).toBe("");
    expect(document.activeElement).toBe(input);
    expect(clearButton()).toBeUndefined();
    expect(container.querySelector<HTMLInputElement>('input[type="checkbox"]')!.checked).toBe(true);
    expect(onSubmit).not.toHaveBeenCalled();
    expect(onCacheChange).not.toHaveBeenCalled();
  });

  it("does not allow clearing a disabled field", () => {
    const { input } = renderInput({ disabled: true });
    const button = Array.from(container!.querySelectorAll("button"))
      .find((item) => item.textContent?.trim() === "Limpar pergunta")!;
    expect(button.disabled).toBe(true);
    act(() => button.click());
    expect(input.value).toBe("Resultado mensal");
  });

  it("allows clearing while generation is in progress if the field is editable", () => {
    renderInput({ isLoading: true });
    const button = Array.from(container!.querySelectorAll("button"))
      .find((item) => item.textContent?.trim() === "Limpar pergunta")!;
    expect(button.disabled).toBe(false);
  });
});
