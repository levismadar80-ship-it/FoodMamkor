import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import Dialog from "@/components/ui/Dialog";
import Pressable from "@/components/ui/Pressable";
import Popover from "@/components/ui/Popover";
import FilterSheet from "@/components/FilterSheet";
import LocationModal from "@/components/LocationModal";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

// MEH-4467: a window opens with a short movement that says where it came from.
// The curves and the frames are measured in a browser (reduced motion is on in
// Playwright and VRT, so neither sees them); what is held here is which
// entrance each shape gets, and that a measured popover is never scaled while
// it is being measured.

const mobile = (matches) =>
  vi.spyOn(window, "matchMedia").mockImplementation((query) => ({
    matches, media: query, addEventListener() {}, removeEventListener() {},
  }));

const openPopover = (props) => {
  render(
    <Popover trigger={<Pressable>פתחי</Pressable>} contentTestId="pop" {...props}>
      תוכן
    </Popover>,
  );
  fireEvent.click(screen.getByText("פתחי"));
  return screen.getByTestId("pop");
};

describe("overlay entrances", () => {
  it("a centred dialog grows in place, and its backdrop fades", () => {
    render(<Dialog onClose={() => {}} label="חלון">תוכן</Dialog>);
    expect(screen.getByRole("dialog")).toHaveClass("enter-dialog");
    expect(screen.getByRole("presentation")).toHaveClass("enter-scrim");
  });

  it("a small sheet fills a 390px phone and is small again from md", () => {
    render(<Dialog onClose={() => {}} label="חלון" mobileSheet size="sm">תוכן</Dialog>);
    expect(screen.getByRole("dialog")).toHaveClass("max-w-md", "md:max-w-sm");
    expect(screen.getByRole("dialog")).not.toHaveClass("max-w-sm");
    expect(screen.getByRole("presentation")).toHaveClass("!m-0"); // a parent that spaces its children must not lift it off the edge
  });

  it("a mobileSheet dialog rises on a phone and is a centred dialog from md", () => {
    render(<Dialog onClose={() => {}} label="חלון" mobileSheet>תוכן</Dialog>);
    expect(screen.getByRole("dialog")).toHaveClass("enter-sheet", "md:enter-dialog");
  });

  it("an anchored popover opens from its trigger's side", () => {
    expect(openPopover({ placement: "top" })).toHaveClass("enter-popover", "rtl:origin-bottom-right");
  });

  it("the popover's phone sheet rises over a fading backdrop", () => {
    const spy = mobile(true);
    expect(openPopover({ sheetOnMobile: true })).toHaveClass("enter-sheet");
    expect(screen.getByTestId("pop-backdrop")).toHaveClass("enter-scrim");
    spy.mockRestore();
  });

  it("an overlay popover is measured at full size, then opens from the trigger", () => {
    const seen = [];
    const real = Element.prototype.getBoundingClientRect;
    const spy = vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function measure() {
      if (this.dataset?.testid === "pop") seen.push(this.className);
      return real.call(this);
    });
    const panel = openPopover({ overlay: true });
    spy.mockRestore();
    expect(seen).toHaveLength(1);
    expect(seen[0]).not.toContain("enter-popover");
    expect(panel).toHaveClass("enter-popover");
    expect(panel.style.transformOrigin).not.toBe("");
  });

  it.each([
    ["the filter window", "lg:enter-popover", () => (
      <FilterSheet open onClose={() => {}} chips={[]} chipState={{}} onToggleChip={() => {}} onClearAll={() => {}} />
    )],
    ["the city window", "sm:enter-dialog", () => <LocationModal open onClose={() => {}} onSelectCity={() => {}} />],
  ])("%s, built by hand, rises on a phone and opens in place on a wide screen", (_name, wide, build) => {
    const spy = mobile(true);
    render(<NextIntlClientProvider locale="he" messages={he}>{build()}</NextIntlClientProvider>);
    expect(screen.getByRole("dialog")).toHaveClass("enter-sheet", wide);
    spy.mockRestore();
  });
});
