import { describe, it, expect } from "vitest";
import { joinSentences } from "@/lib/seo";

// MEH-3652: two owner texts read as two sentences, whatever mark the first
// one ends in.
describe("joinSentences", () => {
  it.each([
    [["מאפייה", "לחם"], "מאפייה. לחם"],
    [["מאפייה.", "לחם"], "מאפייה. לחם"],
    [["מאפייה,", "לחם"], "מאפייה. לחם"],
    [["מאפייה –", "לחם"], "מאפייה. לחם"],
    [["\"טרי.\"", "לחם"], "\"טרי.\" לחם"],
    [["טרי.\u200f", "לחם"], "טרי.\u200f לחם"],
    [[null, " ", "לחם"], "לחם"],
    [["מאפייה", undefined], "מאפייה"],
  ])("%j", (parts, out) => expect(joinSentences(parts)).toBe(out));
});
