import { describe, expect, it } from "vitest";

import { nameMatches } from "@/lib/name-matches";

describe("nameMatches", () => {
  it.each([
    ["ג'ינג'ר ולימון", "ג׳ינג׳ר"],
    ["ג׳ינג׳ר ולימון", "ג’ינג’ר"],
    ['חוות רמב"ם', "רמב״ם"],
    ["בר־כוכבא", "בר-כוכבא"],
    ["Rye Bread", " rye "],
    ["חלה", ""],
  ])("«%s» is found by «%s»", (name, typed) => expect(nameMatches(name, typed)).toBe(true));

  it.each([["מאפיית דור", 'ד"ר'], ["חלה", "׳"], [null, "חלה"]])("«%s» is not found by «%s»", (name, typed) =>
    expect(nameMatches(name, typed)).toBe(false));
});
