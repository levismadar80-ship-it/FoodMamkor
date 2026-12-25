/**
 * MEH-4467: a refused name request is said on the card. Before, the owner came
 * back to an empty form and could not tell that an answer had come.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "@/messages/he.json";

const server = vi.hoisted(() => ({ requests: [] }));
vi.mock("@/lib/api", () => ({ default: { get: () => Promise.resolve({ data: server.requests }) } }));

import { BusinessNameCard } from "@/app/[locale]/producer/dashboard/edit/cards/BusinessNameCard";

const request = (status, name) => ({ id: name, status, requested_name: name });
const show = async (requests) => {
  server.requests = requests;
  render(
    <NextIntlClientProvider locale="he" messages={he}>
      <BusinessNameCard profile={{ name: "מאפיית הבוקר" }} />
    </NextIntlClientProvider>,
  );
  await waitFor(() => expect(screen.getByTestId("name-change-card")).toBeInTheDocument());
};

beforeEach(() => {
  server.requests = [];
});

describe("BusinessNameCard: the answer to the last request", () => {
  it("no request yet: the form alone", async () => {
    await show([]);
    expect(screen.getByTestId("name-change-form")).toBeInTheDocument();
    expect(screen.queryByTestId("name-change-refused")).toBeNull();
  });

  it("the last one was refused: says so, names it, and the form is there", async () => {
    await show([request("rejected", "לחם הבוקר"), request("approved", "ישן")]);
    expect(screen.getByTestId("name-change-refused")).toHaveTextContent("ביקשתם לשנות את השם ל«לחם הבוקר»");
    expect(screen.getByTestId("name-change-input")).toBeInTheDocument();
  });

  it("a newer request waits: the old refusal is not shown", async () => {
    await show([request("pending", "חדש"), request("rejected", "לחם הבוקר")]);
    expect(screen.getByTestId("name-change-pending")).toBeInTheDocument();
    expect(screen.queryByTestId("name-change-refused")).toBeNull();
  });

  it("a newer request was approved: the old refusal is not shown", async () => {
    await show([request("approved", "חדש"), request("rejected", "לחם הבוקר")]);
    expect(screen.getByTestId("name-change-form")).toBeInTheDocument();
    expect(screen.queryByTestId("name-change-refused")).toBeNull();
  });
});
