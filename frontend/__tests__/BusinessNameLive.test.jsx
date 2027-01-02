/**
 * MEH-1872 (30/12/2026): the server says if the new name is on the site now or
 * waits for a person, and the card must not show one as the other.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "@/messages/he.json";

const server = vi.hoisted(() => ({ answer: "" }));
vi.mock("@/lib/api", () => ({
  default: {
    get: () => Promise.resolve({ data: [] }),
    post: (_url, body) => Promise.resolve({ data: { id: "1", status: server.answer, requested_name: body.requested_name } }),
  },
}));

import { BusinessNameCard } from "@/app/[locale]/producer/dashboard/edit/cards/BusinessNameCard";

const onRenamed = vi.fn();
const send = async (answer) => {
  server.answer = answer;
  render(
    <NextIntlClientProvider locale="he" messages={he}>
      <BusinessNameCard profile={{ name: "מאפיית הכפר" }} onRenamed={onRenamed} />
    </NextIntlClientProvider>,
  );
  fireEvent.change(await screen.findByTestId("name-change-input"), { target: { value: "לחם הכפר" } });
  fireEvent.click(screen.getByTestId("name-change-submit"));
};

beforeEach(() => onRenamed.mockClear());

describe("BusinessNameCard: what the server answered", () => {
  it("approved: says the new name is on the site, updates it, keeps the form", async () => {
    await send("approved");
    expect(await screen.findByTestId("name-change-live")).toHaveTextContent("מעכשיו העסק מופיע באתר בשם \"לחם הכפר\"");
    expect(onRenamed).toHaveBeenCalledWith("לחם הכפר");
    expect(screen.queryByTestId("name-change-pending")).toBeNull();
    expect(screen.getByTestId("name-change-form")).toBeInTheDocument();
  });

  it("pending: says it waits, and the name does not move", async () => {
    await send("pending");
    expect(await screen.findByTestId("name-change-pending")).toHaveTextContent("לחם הכפר");
    expect(screen.queryByTestId("name-change-live")).toBeNull();
    expect(onRenamed).not.toHaveBeenCalled();
  });
});
