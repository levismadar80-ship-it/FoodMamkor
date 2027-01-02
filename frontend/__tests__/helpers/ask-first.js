// The question components/ui/use-ask-first.jsx puts before an action that cannot be
// taken back: assert nothing ran yet, then press the confirm button.
import { expect } from "vitest";
import { fireEvent, screen } from "@testing-library/react";

export function confirmAsked(notYet) {
  if (notYet) expect(notYet).not.toHaveBeenCalled();
  fireEvent.click(screen.getByTestId("ask-first-confirm"));
}
