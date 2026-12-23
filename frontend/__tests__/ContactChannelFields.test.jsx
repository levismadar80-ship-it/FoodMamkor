// MEH-4564 follow-up (Sapir 23/12): every contact field carries the logo of its
// channel, and TikTok is one of the fields. A field added without a logo fails.
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import he from "@/messages/he.json";

vi.mock("next-intl", () => ({
  useTranslations: (ns) => (key) => `${ns}.${key}`.split(".").reduce((o, k) => o?.[k], he) ?? `${ns}.${key}`,
}));

import ContactChannelFields from "@/components/ContactChannelFields";
import { CHANNEL_ICONS } from "@/lib/channel-icons";

const blank = {};

describe("ContactChannelFields", () => {
  it("shows a logo inside every field", () => {
    render(<ContactChannelFields values={blank} onChange={() => {}} />);
    const boxes = screen.getAllByRole("textbox");
    expect(boxes).toHaveLength(8);
    // eslint-disable-next-line testing-library/no-node-access -- the logo is decorative, so no role finds it
    expect(boxes.map((b) => b.parentElement.querySelectorAll("svg").length)).toEqual(boxes.map(() => 1));
  });

  it("the logo is the one of that channel", () => {
    render(<ContactChannelFields values={blank} onChange={() => {}} />);
    const drawn = (node) => node.querySelector("svg").innerHTML;
    for (const [name, channel] of [[/טיקטוק/, "tiktok"], [/אינסטגרם/, "instagram"], [/פייסבוק/, "facebook"]]) {
      const Icon = CHANNEL_ICONS[channel];
      const { container } = render(<Icon />);
      // eslint-disable-next-line testing-library/no-node-access, testing-library/no-container -- a decorative logo has no role
      expect(drawn(screen.getByRole("textbox", { name }).parentElement)).toBe(drawn(container));
    }
  });

  it("takes a TikTok handle as typed, with no browser link check on it", () => {
    const onChange = vi.fn();
    render(<ContactChannelFields values={blank} onChange={onChange} />);
    const field = screen.getByRole("textbox", { name: "טיקטוק (שם משתמש או קישור)" });
    expect(field).toHaveAttribute("type", "text");
    fireEvent.change(field, { target: { value: "@hasade" } });
    expect(onChange).toHaveBeenCalledWith("tiktok", "@hasade");
  });
});
