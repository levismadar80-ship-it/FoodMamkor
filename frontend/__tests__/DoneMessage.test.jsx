import { describe, it, expect, vi, afterEach } from "vitest";
import { Activity, useLayoutEffect } from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import DoneMessage from "@/components/ui/DoneMessage";

vi.mock("@/i18n/navigation", async () => ({ Link: (await import("./helpers/plain-link")).PlainLink }));
vi.mock("next-intl", () => ({ useTranslations: () => (key) => key }));

function landsAt(y, height = 120) {
  const scroll = vi.fn();
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({ top: y, height });
  HTMLElement.prototype.scrollIntoView = scroll;
  return scroll;
}
afterEach(() => {
  vi.restoreAllMocks();
  delete HTMLElement.prototype.scrollIntoView;
});

describe("DoneMessage (MEH-4467)", () => {
  it("takes focus, and stays put when it is already in view", () => {
    const scroll = landsAt(200);
    render(<DoneMessage testId="done" title="נשלח" />);
    expect(screen.getByTestId("done")).toHaveFocus();
    expect(scroll).not.toHaveBeenCalled();
  });

  it("a page shown again with Back keeps its place", () => {
    const scroll = landsAt(700);
    const page = (mode) => <Activity mode={mode}><DoneMessage testId="done" title="נשלח" /></Activity>;
    const { rerender } = render(page("visible"));
    expect(scroll).toHaveBeenCalledTimes(1);
    screen.getByTestId("done").blur();
    rerender(page("hidden"));
    rerender(page("visible"));
    expect(scroll).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("done")).not.toHaveFocus();
  });

  it("is read out by its title when focus lands on it", () => {
    render(<DoneMessage title="נשלח" body="נחזור אליכם" />);
    expect(screen.getByRole("group", { name: "נשלח" })).toHaveFocus();
  });

  it.each([-400, 20, 700])("comes into view when it landed at %i", (y) => {
    const scroll = landsAt(y);
    render(<DoneMessage title="נשלח" />);
    expect(scroll).toHaveBeenCalledTimes(1);
  });

  it("a short one lands in the middle, a tall one from its title", () => {
    const short = landsAt(700);
    render(<DoneMessage title="נשלח" />);
    expect(short).toHaveBeenCalledWith({ block: "center" });
    const tall = landsAt(700, 600);
    render(<DoneMessage title="נשלח" />);
    expect(tall).toHaveBeenCalledWith({ block: "start" });
  });

  it("heading=page starts at the top of the page", () => {
    const scroll = landsAt(-400);
    const toTop = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    render(<DoneMessage heading="page" title="נשלח" />);
    expect(toTop).toHaveBeenCalledWith(0, 0);
    expect(scroll).not.toHaveBeenCalled();
  });

  // A parent's layout effect runs after its children's and still before the
  // paint; a passive effect would come later, one painted frame of footer.
  it("is at the top before the browser paints", () => {
    const toTop = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    const before = [];
    function Page() {
      useLayoutEffect(() => { before.push(toTop.mock.calls.length); }, []);
      return <DoneMessage heading="page" title="נשלח" />;
    }
    render(<Page />);
    expect(before).toEqual([1]);
  });

  it.each([["page", 1], ["step", 2], ["section", 2], ["panel", 3]])("heading=%s is an h%i", (heading, level) => {
    render(<DoneMessage heading={heading} title="נשלח" />);
    expect(screen.getByRole("heading", { level })).toHaveTextContent("נשלח");
  });

  it("the way on: a link or a button, the wanted one first, both full width", () => {
    const again = vi.fn();
    render(<DoneMessage title="נשלח" primary={{ href: "/", label: "הביתה" }} secondary={{ label: "עוד אחת", onClick: again }} />);
    const link = screen.getByRole("link");
    const button = screen.getByRole("button");
    expect(link.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(link).toHaveClass("w-full");
    expect(button).toHaveClass("w-full");
    fireEvent.click(button);
    expect(again).toHaveBeenCalledTimes(1);
  });

  it("no actions: no empty row", () => {
    const { container } = render(<DoneMessage title="נשלח" body="נחזור אליכם" />);
    expect(container.querySelector("[data-chat-hide]")).toBeNull();
  });
});
