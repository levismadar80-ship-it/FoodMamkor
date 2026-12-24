// MEH-4564 follow-up (Sapir 23/12): every contact field carries the logo of its
// channel, and TikTok is one of the fields. A field added without a logo fails.
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import he from "@/messages/he.json";

vi.mock("next-intl", () => ({
  useTranslations: (ns) => (key) => `${ns}.${key}`.split(".").reduce((o, k) => o?.[k], he) ?? `${ns}.${key}`,
}));

// Each channel's icon carries its channel's name here, so a test can read which
// logo a field drew. Which picture a channel has is lib/channel-icons.js's job.
vi.mock("@/lib/channel-icons", async (original) => {
  const { CHANNEL_ICONS } = await original();
  const named = (channel) => {
    const NamedIcon = () => <svg data-testid={`logo-${channel}`} />;
    return NamedIcon;
  };
  return { CHANNEL_ICONS: Object.fromEntries(Object.keys(CHANNEL_ICONS).map((c) => [c, named(c)])) };
});

import ContactChannelFields from "@/components/ContactChannelFields";

const blank = {};

describe("ContactChannelFields", () => {
  it("shows a logo for every field", () => {
    render(<ContactChannelFields values={blank} onChange={() => {}} />);
    expect(screen.getAllByRole("textbox")).toHaveLength(8);
    expect(screen.getAllByTestId(/^logo-/)).toHaveLength(8);
  });

  it.each([
    ["instagram", "instagram"],
    ["tiktok", "tiktok"],
    ["facebook", "facebook"],
    ["contact_email", "email"],
    ["external_order_form", "external_order"],
    ["reservation_url", "reservation"],
  ])("the %s field shows the logo of the %s channel", (field, channel) => {
    render(<ContactChannelFields values={blank} onChange={() => {}} fields={[field]} />);
    expect(screen.getAllByTestId(/^logo-/)).toHaveLength(1);
    expect(screen.getByTestId(`logo-${channel}`)).toBeInTheDocument();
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
