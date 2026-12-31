import { fireEvent, screen, waitFor } from "@testing-library/react";
import { expect } from "vitest";

export function openAiModal(): HTMLElement {
  const existing = screen.queryByTestId("ai-prompt-modal");
  if (existing !== null) {
    return existing;
  }
  fireEvent.click(screen.getByTestId("ai-floating-pill"));
  return screen.getByTestId("ai-prompt-modal");
}

export function aiPromptTextarea(): HTMLTextAreaElement {
  openAiModal();
  return document.getElementById("diagram-prompt") as HTMLTextAreaElement;
}

export function aiModeRadio(name: string): HTMLInputElement {
  openAiModal();
  return screen.getByRole<HTMLInputElement>("radio", { name });
}

export function submitAiPrompt(prompt?: string): boolean {
  openAiModal();
  if (prompt !== undefined) {
    fireEvent.change(aiPromptTextarea(), { target: { value: prompt } });
  }
  const modal = screen.getByTestId("ai-prompt-modal");
  const form = modal.querySelector("form");
  if (form === null) {
    throw new Error("AI modal form not found");
  }
  return fireEvent.submit(form);
}

export function submitAiPromptWithMode(modeLabel: string, prompt: string): void {
  openAiModal();
  fireEvent.click(aiModeRadio(modeLabel));
  submitAiPrompt(prompt);
}

export function waitForGenerationToast(): Promise<HTMLElement> {
  return screen.findByText(/Generated with /i);
}

export async function waitForGenerationSuccess(): Promise<void> {
  await waitFor(() => {
    if (screen.queryByTestId("ai-prompt-modal") !== null) {
      throw new Error("AI modal still open");
    }
  });
  const toast = await screen.findByText(/Generated with /i);
  expect(toast).toBeTruthy();
}
