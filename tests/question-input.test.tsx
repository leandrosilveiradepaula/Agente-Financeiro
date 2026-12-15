import React, { act } from "react";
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
