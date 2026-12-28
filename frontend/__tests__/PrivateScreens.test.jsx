/**
 * MEH-4467: the screens that show people's own details (names, orders,
 * messages) tell the session recorder, Microsoft Clarity, to hide their words.
 * A screen here that loses the mark goes red. Not seen: a new screen nobody
 * added to the list, and what Clarity itself does with the mark.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import PrivateScreen from "@/components/PrivateScreen";
import { PERSONAL_ROUTES } from "@/components/i18n/RouteMessagesProvider";
import Dialog from "@/components/ui/Dialog";

const read = (file) => readFileSync(path.join(process.cwd(), file), "utf8");

describe("screens with people's details are masked in session recordings", () => {
  it.each(["producer/dashboard", "admin", "settings"])("%s wraps its pages in PrivateScreen", (route) => {
    expect(read(`app/[locale]/${route}/layout.js`)).toContain("<PrivateScreen>");
  });

  it.each(["my-orders", "messages", "order/[id]", "registration/[token]"])("%s is marked personal", (route) => {
    expect(PERSONAL_ROUTES.has(route)).toBe(true);
    expect(read(`app/[locale]/${route}/layout.js`)).toContain(`routeMessagesLayout("${route}")`);
  });

  it("routeMessagesLayout puts a personal route inside PrivateScreen", () => {
    expect(read("components/i18n/RouteMessagesProvider.jsx")).toMatch(/personal \? <PrivateScreen>/);
  });

  // Drawn on document.body, outside any screen's wrapper.
  it.each([
    "components/RegistrationOverlays.jsx",
    "components/owner-assistant/OwnerAssistantPanel.jsx",
    "components/AccountSheet.jsx",
    "components/Header.jsx",
    "components/HeaderAccountButton.jsx",
    "components/BottomNav.jsx",
    "components/ChatWidget.jsx",
  ])("%s carries the mark itself", (file) => {
    expect(read(file)).toContain('data-clarity-mask="true"');
  });

  // Clarity masks text; it sends an aria-label as it is (clarity-js scrub.ts).
  it.each(["components/Header.jsx", "components/HeaderAccountButton.jsx", "components/BottomNav.jsx"])(
    "%s does not put her name in an aria-label",
    (file) => {
      expect(read(file)).not.toMatch(/aria-label=\{[^}]*(user\.name|account\.menu\.aria)/);
    },
  );

  it("the wrapper marks what is inside it and draws no box", () => {
    render(<PrivateScreen><p>דנה כהן</p></PrivateScreen>);
    const wrapper = screen.getByText("דנה כהן").closest("[data-clarity-mask='true']");
    expect(wrapper).toHaveClass("contents");
  });

  it("every Dialog is marked, since it is drawn on document.body", () => {
    render(<Dialog open onClose={() => {}} label="פרטי הזמנה"><p>דנה כהן</p></Dialog>);
    expect(screen.getByText("דנה כהן").closest("[data-clarity-mask='true']")).toBeInTheDocument();
  });
});
