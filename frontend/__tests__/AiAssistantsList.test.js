// MEH-2109: the assistant names in the /mcp title read in list order in
// Hebrew. Without a right-to-left mark after each comma the Latin names form
// one LTR run and a Hebrew reader meets the last of them first.
import { describe, it, expect } from "vitest";
import { AI_ASSISTANTS, formatAiAssistants } from "@/lib/ai-assistants";

describe("formatAiAssistants", () => {
  it("he: every name, each comma followed by an RLM, the last joined with ו-", () => {
    const text = formatAiAssistants("he");
    for (const name of AI_ASSISTANTS) expect(text).toContain(name);
    expect(text.split(", ‏")).toHaveLength(AI_ASSISTANTS.length - 1);
    expect(text).toContain(`ו-${AI_ASSISTANTS.at(-1)}`);
  });

  it("en: plain list, no RLM", () => {
    const text = formatAiAssistants("en");
    expect(text).not.toContain("‏");
    expect(text.endsWith(`and ${AI_ASSISTANTS.at(-1)}`)).toBe(true);
  });
});
