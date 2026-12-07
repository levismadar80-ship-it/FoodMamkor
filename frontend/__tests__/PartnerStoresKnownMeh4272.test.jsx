/**
 * MEH-4272: the «חנויות מוכרות» chips under «שמות החנויות». A tap adds the
 * store to the names; a store already in the names has no chip; with no
 * known store left (0) or a failed read there is no chip row at all.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { useState } from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { SWRConfig } from "swr";
import he from "../messages/he.json";
import api from "@/lib/api";
import PartnerStoresField, { appendStore } from "@/components/PartnerStoresField";

vi.mock("@/lib/api", () => ({
  default: { get: vi.fn(), put: vi.fn(), post: vi.fn() },
}));

const P = he.partner_stores;
const addLabel = (name) => P.known_add.replace("{name}", name);

function Harness({ initial, onChange }) {
  const [value, setValue] = useState(initial);
  return (
    <PartnerStoresField
      value={value}
      onChange={(next) => {
        setValue(next);
        onChange(next);
      }}
    />
  );
}

function wrap(initial, onChange = vi.fn()) {
  render(
    <SWRConfig value={{ provider: () => new Map() }}>
      <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
        <Harness initial={initial} onChange={onChange} />
      </NextIntlClientProvider>
    </SWRConfig>,
  );
  return onChange;
}

beforeEach(() => {
  vi.clearAllMocks();
  api.get.mockResolvedValue({ data: ["פארמרים", "הענתיות", "עלה הביתה"] });
});

describe("appendStore", () => {
  it("joins with one comma, whatever separator was left at the end", () => {
    expect(appendStore("", "פארמרים")).toBe("פארמרים");
    expect(appendStore("פארמרים", "הענתיות")).toBe("פארמרים, הענתיות");
    expect(appendStore("פארמרים, ", "הענתיות")).toBe("פארמרים, הענתיות");
  });
});

describe("PartnerStoresField — known-store chips", () => {
  it("closed: no read and no chips", () => {
    wrap([]);
    expect(api.get).not.toHaveBeenCalled();
    expect(screen.queryByText(P.known_label)).toBeNull();
  });

  it("open with many known: a chip per store not yet chosen, and a tap adds it", async () => {
    const onChange = wrap(["פארמרים"]);
    await screen.findByRole("button", { name: addLabel("הענתיות") });
    expect(api.get.mock.calls[0][0]).toBe("/partner-stores");
    expect(screen.queryByRole("button", { name: addLabel("פארמרים") })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: addLabel("הענתיות") }));
    expect(onChange).toHaveBeenLastCalledWith(["פארמרים", "הענתיות"]);
    expect(screen.getByDisplayValue("פארמרים, הענתיות")).toBeTruthy();
    // The picked store's chip is gone; one known store is left.
    expect(screen.queryByRole("button", { name: addLabel("הענתיות") })).toBeNull();
    expect(screen.getAllByRole("button", { name: /^להוסיף את/ })).toHaveLength(1);
  });

  it("open, one known store left, tapped: the chip row goes away (0 left)", async () => {
    api.get.mockResolvedValue({ data: ["פארמרים", "Green Box"] });
    wrap(["פארמרים"]);
    fireEvent.click(await screen.findByRole("button", { name: addLabel("Green Box") }));
    expect(screen.queryByText(P.known_label)).toBeNull();
  });

  it("a store typed in another letter case counts as chosen", async () => {
    api.get.mockResolvedValue({ data: ["Green Box", "פארמרים"] });
    wrap(["green box"]);
    await screen.findByRole("button", { name: addLabel("פארמרים") });
    expect(screen.queryByRole("button", { name: addLabel("Green Box") })).toBeNull();
  });

  it("a failed read: no chips, the names field still works", async () => {
    api.get.mockRejectedValue(new Error("network"));
    const onChange = wrap(["פארמרים"]);
    await waitFor(() => expect(api.get).toHaveBeenCalled());
    expect(screen.queryByText(P.known_label)).toBeNull();
    fireEvent.change(screen.getByDisplayValue("פארמרים"), { target: { value: "פארמרים, שוק" } });
    expect(onChange).toHaveBeenLastCalledWith(["פארמרים", "שוק"]);
  });

  it("at the server's cap of stores: no chips, even with known stores left", async () => {
    const ten = Array.from({ length: 10 }, (_, i) => `חנות ${i}`);
    wrap(ten);
    await waitFor(() => expect(api.get).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByText(P.known_label)).toBeNull();
  });
});
