/**
 * 24/12/2026: the head of the «מה קורה» pages downloads no picture at all
 * (03/12 it was a w_1920 photo on a phone; the band is gone since).
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";

vi.mock("next-intl", () => ({ useTranslations: (ns) => (k) => (ns ? `${ns}.${k}` : k) }));
vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ prefetch: () => {} }),
  Link: ({ children, href, ...rest }) => (
    <a href={typeof href === "string" ? href : "#"} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("@/lib/use-hub-nav-gate", () => ({
  useHubNavGate: () => false,
  useHubNavGateState: () => ({ visible: false, settled: true }),
}));

import HubShell from "@/components/HubShell";

describe("HubShell head", () => {
  it("shows the title and the line under it, with no image in any form", () => {
    const { container } = render(<HubShell active="events" title="אירועים" subtitle="שווקים וירידים" />);
    const head = screen.getByTestId("hub-head");
    expect(head).toContainElement(screen.getByRole("heading", { level: 1, name: "אירועים" }));
    expect(screen.getByTestId("hub-head-subtitle")).toHaveTextContent("שווקים וירידים");
    expect(container.querySelector("img, picture, [style*='url(']")).toBeNull();
    expect(container.innerHTML).not.toContain("bg-[image:");
  });
});
