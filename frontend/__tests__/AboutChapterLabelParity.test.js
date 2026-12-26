import { describe, it, expect } from "vitest";

import he from "@/messages/he.json";
import en from "@/messages/en.json";

/**
 * Refs MEH-2827 (Sapir 23/12/2026) — /about has no chapter marks: one heading a
 * section, no small label above it. Until then this file held each chapter
 * label (MEH-1130) equal to the eyebrow it replaced; both are gone, so what is
 * left to hold is that neither comes back into the messages, in either language.
 */
describe("/about has one heading a section, no label above it", () => {
  it.each([
    ["he", he.about],
    ["en", en.about],
  ])("%s: no chapter labels and no eyebrows in the messages", (_locale, about) => {
    expect(about.consumer.values.heading).toBeTruthy(); // control: the right namespace
    expect(Object.keys(about)).not.toContain("chapter");
    expect(JSON.stringify(about)).not.toContain('"eyebrow"');
  });
});
