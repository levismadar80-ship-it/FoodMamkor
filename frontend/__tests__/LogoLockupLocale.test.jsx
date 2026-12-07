import { describe, it, expect, vi } from "vitest";
import { render } from "@testing-library/react";

// MEH-4380: the site logo follows the site language. /he keeps the Hebrew
// lockup images (light + MEH-4353 dark); /en shows the seeds + «Mehamakor».
vi.mock("next/image", () => ({
  default: ({ priority: _p, ...props }) => <img alt={props.alt ?? ""} {...props} />,
}));

import LogoLockup from "@/components/brand/LogoLockup";

describe("LogoLockup follows the locale (MEH-4380)", () => {
  it("he: the two Hebrew lockup images, no Latin word", () => {
    const { container } = render(<LogoLockup locale="he" width={111} height={42} />);
    const srcs = [...container.querySelectorAll("img")].map((i) => i.getAttribute("src"));
    expect(srcs).toEqual(["/logo.png", "/logo-dark.png"]);
    expect(container.textContent).not.toContain("Mehamakor");
  });

  it("en: seed mark + «Mehamakor», no Hebrew lockup image, mark first in LTR", () => {
    const { container } = render(<LogoLockup locale="en" width={111} height={42} />);
    expect(container.querySelectorAll("img")).toHaveLength(0);
    const lockup = container.querySelector('[data-logo-locale="en"]');
    expect(lockup?.getAttribute("dir")).toBe("ltr");
    expect(lockup?.textContent).toBe("Mehamakor");
    expect(lockup?.firstElementChild?.tagName.toLowerCase()).toBe("svg");
    // Decorative: the wrapping link is the accessible name (MEH-3412).
    expect(lockup?.getAttribute("aria-hidden")).toBe("true");
  });
});
