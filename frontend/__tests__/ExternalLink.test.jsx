/**
 * ui/ExternalLink (MEH-4467 debt sweep) and its codemod
 * (scripts/codemods/external-link.mjs): a link that leaves the site.
 */
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import ExternalLink from "@/components/ui/ExternalLink";
import { transform, leavesSite } from "../../scripts/codemods/external-link.mjs";

describe("ui/ExternalLink", () => {
  it("same tab: no target, no rel, the caller's classes only", () => {
    render(<ExternalLink href="mailto:a@b.co" className="underline">a@b.co</ExternalLink>);
    const a = screen.getByRole("link", { name: "a@b.co" });
    expect(a).toHaveAttribute("href", "mailto:a@b.co");
    expect(a).not.toHaveAttribute("target");
    expect(a).not.toHaveAttribute("rel");
    expect(a.className).toBe("underline");
  });

  it("newTab: _blank with noopener noreferrer, and keeps a rel token of the caller", () => {
    render(<ExternalLink href="https://x.example" newTab rel="nofollow">x</ExternalLink>);
    const a = screen.getByRole("link", { name: "x" });
    expect(a).toHaveAttribute("target", "_blank");
    expect(a.getAttribute("rel").split(" ").sort()).toEqual(["nofollow", "noopener", "noreferrer"]);
  });

  it("newTab wins over a stray target passed through the rest props", () => {
    render(<ExternalLink href="https://y.example" newTab {...{ target: "_self" }}>y</ExternalLink>);
    expect(screen.getByRole("link", { name: "y" })).toHaveAttribute("target", "_blank");
  });
});

const SRC = `import React from "react";

export default function F({ url, loginHref }) {
  return (
    <p>
      <a href="https://w3.org" target="_blank" rel="noopener noreferrer nofollow" className="underline">
        w3
      </a>
      <a href={\`mailto:\${email}\`} className="x">mail</a>
      <a href={url} target="_blank" rel="noopener noreferrer">url</a>
      <a href="#reviews">reviews</a>
      <a href="/about">about</a>
      <a href={loginHref}>login</a>
      <a {...props}>spread</a>
    </p>
  );
}
`;

describe("external-link codemod", () => {
  const { out, moved, skipped } = transform(SRC);

  it("moves the three that leave the site and adds one import", () => {
    expect(moved).toEqual([6, 9, 10]);
    expect(out.match(/import ExternalLink from "@\/components\/ui\/ExternalLink";/g)).toHaveLength(1);
    expect(out).toContain('<ExternalLink href="https://w3.org" newTab rel="nofollow" className="underline">');
    expect(out).toContain('<ExternalLink href={`mailto:${email}`} className="x">mail</ExternalLink>');
    expect(out).toContain("<ExternalLink href={url} newTab>url</ExternalLink>");
  });

  it("skips an in-page anchor, a page of ours, an unchecked expression and a spread", () => {
    expect(skipped.map((s) => s.why)).toEqual([
      "in-page",
      "internal",
      "expression href (check by hand, then --expr)",
      "spread",
    ]);
    expect(out).toContain('<a href="#reviews">reviews</a>');
    expect(out).toContain('<a href="/about">about</a>');
  });

  it("--expr moves an expression href checked by hand", () => {
    expect(transform(SRC, { expr: true }).moved).toContain(13);
  });

  it("knows what leaves the site", () => {
    for (const h of ["https://a", "http://a", "mailto:a", "tel:1", "waze:x"]) expect(leavesSite(h)).toBe(true);
    for (const h of ["/a", "#a", "", "javascript:x"]) expect(leavesSite(h)).toBe(false);
  });
});
