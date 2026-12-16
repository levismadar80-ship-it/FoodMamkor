// MEH-3461: one `tel:` builder, telHref in lib/contact-method.js. That no other
// file builds one is the ESLint rule structural/tel-href-owner
// (eslint-rules/structural.mjs, MEH-3531); this file tests the builder.
import { describe, it, expect } from "vitest";
import { telHref } from "@/lib/contact-method";

describe("MEH-3461: telHref", () => {
  it("telHref drops separators, keeps a leading +, and is null for nothing", () => {
    expect(telHref(" 052-123 4567 ")).toBe("tel:0521234567");
    expect(telHref("+972 (52) 123-4567")).toBe("tel:+972521234567");
    expect(telHref("")).toBeNull();
    expect(telHref(null)).toBeNull();
    expect(telHref(" - ")).toBeNull();
  });
});
