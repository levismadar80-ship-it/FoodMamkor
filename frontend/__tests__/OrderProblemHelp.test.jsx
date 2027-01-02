/**
 * MEH-4118 — «יש בעיה בהזמנה?» on the order page: closed until asked; open,
 * the business first (its contact button stands right above, in
 * OrderBusinessLinks), then Mehamakor's contact form with the «order» topic.
 * A business that cannot be read leaves only the line to us. Real he.json.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { SWRConfig } from "swr";
import he from "../messages/he.json";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn() } }));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }) => <a href={href} {...rest}>{children}</a>,
}));

import api from "@/lib/api";
import { GetProducerProducersProducerIdGetResponse } from "@/lib/generated/api.zod";
import OrderProblemHelp from "@/app/[locale]/order/[id]/OrderProblemHelp";
import { contractRow, uuidFor } from "./helpers/contract-row";

const ID = uuidFor("bakery");
const P = he.order_status.problem;
const business = (over = {}) =>
  contractRow(GetProducerProducersProducerIdGetResponse, {
    id: ID,
    name: "המאפייה של רותי",
    primary_contact_method: "whatsapp",
    phone: "0501234567",
    ...over,
  });

const show = (props = {}) =>
  render(
    <SWRConfig value={{ provider: () => new Map() }}>
      <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
        <OrderProblemHelp producerId={ID} {...props} />
      </NextIntlClientProvider>
    </SWRConfig>,
  );

async function settled() {
  await waitFor(() => expect(api.get).toHaveBeenCalled());
  await act(async () => {
    await vi.mocked(api.get).mock.results.at(-1)?.value?.catch?.(() => {});
  });
}

beforeEach(() => vi.mocked(api.get).mockClear());

describe("OrderProblemHelp", () => {
  it("control: the fixture parses as a business page", () => {
    expect(GetProducerProducersProducerIdGetResponse.safeParse(business()).success).toBe(true);
  });

  it("is closed until she asks", async () => {
    vi.mocked(api.get).mockResolvedValue({ data: business() });
    show();
    await settled();
    const row = screen.getByTestId("order-problem");
    expect(within(row).getByText(P.toggle)).toBeVisible();
    expect(screen.getByTestId("order-problem-contact")).not.toBeVisible();
    expect(row.open).toBe(false);
  });

  it("open: the business first, then us, and no second contact button", async () => {
    vi.mocked(api.get).mockResolvedValue({ data: business() });
    show();
    await settled();
    const panel = screen.getByTestId("order-problem");
    fireEvent.click(within(panel).getByText(P.toggle));
    expect(panel.open).toBe(true);
    expect(panel.textContent).toContain("הכי מהר לפתור את זה ישירות מול");
    expect(panel.textContent).toContain("המאפייה של רותי");
    // The one contact button is right above, in the same card (OrderBusinessLinks).
    expect(screen.queryByTestId("primary-contact-button")).toBeNull();
    expect(panel.textContent).toContain(P.then_us);
    expect(screen.getByTestId("order-problem-contact").getAttribute("href")).toBe("/contact?topic=order");
  });

  it("a business that cannot be read leaves only the line to us", async () => {
    // A body that does not parse is no business (rule 19), the same as a 404.
    vi.mocked(api.get).mockResolvedValue({ data: { id: ID } });
    show();
    await settled();
    const panel = screen.getByTestId("order-problem");
    fireEvent.click(within(panel).getByText(P.toggle));
    expect(screen.queryByTestId("primary-contact-button")).toBeNull();
    expect(panel.textContent).toContain(P.us_only);
    expect(panel.textContent).not.toContain(P.then_us);
    expect(screen.getByTestId("order-problem-contact")).toBeTruthy();
  });
});
