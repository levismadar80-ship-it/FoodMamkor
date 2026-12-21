/**
 * MEH-2526 (21/12) — the buyer's order page puts the business page's own
 * «קבלת עדכונים» under the business row (OrderBusinessUpdates through
 * OrderBusinessLinks' `updates` slot), and opens the channel panel when the
 * button asks for it (updates turned on with no channel yet).
 *
 * Pins WHERE and the WIRING. The button's own behaviour (login hand-off,
 * favorite + alerts writes) is pinned in ProducerUpdatesButton.test.jsx.
 */
import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { SWRConfig } from "swr";
import he from "../messages/he.json";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn() } }));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }) => <a href={href} {...rest}>{children}</a>,
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock("@/lib/contact-tracking", () => ({ trackPrimaryCtaClick: vi.fn() }));
vi.mock("@/components/AlertPrefsPanel", () => ({
  default: ({ producerId, producerName, onClose }) => (
    <div data-testid="alert-prefs-panel" data-producer={producerId}>
      {producerName}
      <button data-testid="panel-close" onClick={onClose} />
    </div>
  ),
}));
const seen = vi.hoisted(() => ({ props: [] }));
vi.mock("@/components/ProducerUpdatesButton", () => ({
  default: (props) => {
    seen.props.push(props);
    return <button data-testid="producer-updates-button" onClick={() => props.onOpenAlerts?.()} />;
  },
}));

import api from "@/lib/api";
import { GetProducerProducersProducerIdGetResponse } from "@/lib/generated/api.zod";
import OrderBusinessLinks from "@/app/[locale]/order/[id]/OrderBusinessLinks";
import OrderBusinessUpdates from "@/app/[locale]/order/[id]/OrderBusinessUpdates";
import { contractRow, uuidFor } from "./helpers/contract-row";

const ID = uuidFor("honey");
const NAME = "חוות הדבש";
const renderUpdates = (producer) => <OrderBusinessUpdates producer={producer} />;

const show = (props) =>
  render(
    <SWRConfig value={{ provider: () => new Map() }}>
      <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
        <OrderBusinessLinks producerId={ID} {...props} />
      </NextIntlClientProvider>
    </SWRConfig>,
  );

describe("«קבלת עדכונים» on the order page (MEH-2526)", () => {
  it("sits inside the business block, for this business", async () => {
    vi.mocked(api.get).mockResolvedValue({ data: contractRow(GetProducerProducersProducerIdGetResponse, { id: ID, name: NAME, slug: "honey-farm" }) });
    show({ updates: renderUpdates });
    const block = await screen.findByTestId("order-business");
    expect(within(block).getByTestId("producer-updates-button")).toBeTruthy();
    expect(seen.props.at(-1).producerId).toBe(ID);
  });

  it("opens the channel panel when the button asks, and closes it", async () => {
    vi.mocked(api.get).mockResolvedValue({ data: contractRow(GetProducerProducersProducerIdGetResponse, { id: ID, name: NAME, slug: "honey-farm" }) });
    show({ updates: renderUpdates });
    const button = await screen.findByTestId("producer-updates-button");
    expect(screen.queryByTestId("alert-prefs-panel")).toBeNull();
    fireEvent.click(button);
    const panel = screen.getByTestId("alert-prefs-panel");
    expect(panel.getAttribute("data-producer")).toBe(ID);
    expect(panel.textContent).toContain(NAME);
    fireEvent.click(screen.getByTestId("panel-close"));
    expect(screen.queryByTestId("alert-prefs-panel")).toBeNull();
  });

  it("without the slot (the cart's use of the module) there is no button", async () => {
    vi.mocked(api.get).mockResolvedValue({ data: contractRow(GetProducerProducersProducerIdGetResponse, { id: ID, name: NAME, slug: "honey-farm" }) });
    show({});
    await screen.findByTestId("order-business");
    expect(screen.queryByTestId("producer-updates-button")).toBeNull();
  });
});
