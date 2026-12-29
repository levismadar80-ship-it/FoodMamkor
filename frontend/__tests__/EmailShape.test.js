import { describe, it, expect } from "vitest";
import { validateEmail } from "@/lib/validators";

// The browser runs this on every key press in some forms. The earlier pattern
// tried every dot against every other one, so a long pasted text froze the tab.
describe("validateEmail", () => {
  it.each(["a@b.co", " dana@shop.co.il ", "a@b..c", "a.b+c@d.e", "א@ב.ג"])("accepts %s", (email) => {
    expect(validateEmail(email)).toBe(true);
  });

  it.each(["", "a", "a@", "@b.co", "a@b", "a@.b", "a@b.", "a@@b.co", "a@b@c.co", "a b@c.co", "a@b .co"])("refuses «%s»", (email) => {
    expect(validateEmail(email)).toBe(false);
  });

  it("answers at once on a long hostile text", () => {
    const start = performance.now();
    expect(validateEmail(`a@${".".repeat(50_000)}@`)).toBe(false);
    expect(performance.now() - start).toBeLessThan(500);
  });
});
