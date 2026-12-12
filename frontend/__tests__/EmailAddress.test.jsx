// MEH-2109: an email address breaks only before «@», never inside a word.
import { describe, it, expect } from "vitest";
import { render } from "@testing-library/react";
import EmailAddress, { emailParts } from "@/components/ui/EmailAddress";

describe("emailParts", () => {
  it("splits at the last @", () => {
    expect(emailParts("hello@mehamakor.co.il")).toEqual(["hello", "@mehamakor.co.il"]);
    expect(emailParts('"a@b"@example.com')).toEqual(['"a@b"', "@example.com"]);
  });
  it("keeps a string with no usable @ whole, and empty as nothing", () => {
    expect(emailParts("no-at-sign")).toEqual(["no-at-sign"]);
    expect(emailParts("@lead")).toEqual(["@lead"]);
    expect(emailParts("")).toEqual([]);
  });
});

describe("EmailAddress", () => {
  it("reads as the whole address, with one break before @ and none inside a word", () => {
    const { container } = render(<EmailAddress email="demo-owner@example.com" />);
    const box = container.querySelector("[data-email-address]");
    expect(box.textContent).toBe("demo-owner@example.com");
    expect(box.getAttribute("dir")).toBe("ltr");
    const spans = [...box.querySelectorAll("span")];
    expect(spans.map((s) => s.textContent)).toEqual(["demo-owner", "@example.com"]);
    for (const s of spans) expect(s.className).toContain("whitespace-nowrap");
    const wbrs = box.querySelectorAll("wbr");
    expect(wbrs).toHaveLength(1);
    expect(wbrs[0].nextSibling.textContent).toBe("@example.com");
    expect(box.className).not.toContain("break-all");
  });
});
