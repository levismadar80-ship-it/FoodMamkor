/**
 * MEH-3625: the values a form was opened with travel beside its save.
 * The server's half is tests/test_meh3625_edit_conflict.py.
 */
import { describe, it, expect } from "vitest";
import { renderHook } from "@testing-library/react";
import { useSeen, withSeen } from "@/lib/use-seen";

describe("withSeen", () => {
  it("adds the opening value of each field the record has, and only those", () => {
    const record = { name: "מאפייה", phone: null, city: "חיפה" };
    expect(withSeen({ name: "חדש", phone: "050", asDraft: true }, record)).toEqual({
      name: "חדש",
      phone: "050",
      asDraft: true,
      seen: { name: "מאפייה", phone: null },
    });
  });

  it("reads category_ids from the categories the API sends", () => {
    expect(withSeen({ category_ids: ["b"] }, { categories: [{ id: "a", name: "לחם" }] }).seen).toEqual({
      category_ids: ["a"],
    });
  });

  it("reads delivery_area_cities from the delivery areas the API sends", () => {
    const record = { delivery_areas: [{ city: "חיפה", min_order: 50 }] };
    expect(withSeen({ delivery_area_cities: [] }, record).seen).toEqual({ delivery_area_cities: ["חיפה"] });
  });

  it("with no record, or none of its fields, the payload is left alone", () => {
    const payload = { name: "חדש" };
    expect(withSeen(payload, null)).toBe(payload);
    expect(withSeen(payload, { other: 1 })).toBe(payload);
  });
});

describe("useSeen, for a form that stays open after a save", () => {
  it("a changed field moves on to what the server stored", () => {
    const { result } = renderHook(() => useSeen({ phone: "0501111111" }));
    const payload = { phone: "050-2222222" };
    result.current.saved(payload, { data: { phone: "0502222222" } });
    expect(result.current.add(payload).seen).toEqual({ phone: "0502222222" });
  });

  it("a field left alone keeps its opening value, though the server now holds somebody else's", () => {
    const { result } = renderHook(() => useSeen({ phone: "1", website: null }));
    const payload = { phone: "2", website: "" };
    result.current.saved(payload, { data: { phone: "2", website: "https://new.example" } });
    // The form still shows an empty website; claiming to have seen the new one
    // would let the next save erase it.
    expect(result.current.add(payload).seen).toEqual({ phone: "2", website: null });
  });

  it("a response without the field falls back to what was sent", () => {
    const { result } = renderHook(() => useSeen({ images: ["a"], categories: [{ id: 1 }] }));
    result.current.saved({ images: ["a", "b"], category_ids: [1, 2] }, undefined);
    expect(result.current.add({ images: [], category_ids: [] }).seen).toEqual({
      images: ["a", "b"],
      category_ids: [1, 2],
    });
  });

  it("a changed delivery card takes the whole group as stored: a zone's terms land on its cities", () => {
    const { result } = renderHook(() => useSeen({ delivery_areas: [{ city: "עכו", delivery_fee: 20 }], delivery_zones: [] }));
    const payload = { delivery_areas: [{ city: "עכו", delivery_fee: 20 }], delivery_zones: [{ name: "צפון", delivery_fee: 30 }] };
    const data = { delivery_areas: [{ city: "עכו", delivery_fee: 30 }], delivery_zones: [{ name: "צפון", delivery_fee: 30 }] };
    result.current.saved(payload, { data });
    expect(result.current.add(payload).seen).toEqual(data);
  });

  it("stored rows carry more keys than the form sends, in another order; that is not a change", () => {
    const opened = [{ id: "v1", position: 0, in_stock: true, name: "קטן", price_agorot: null }];
    const { result } = renderHook(() => useSeen({ variants: opened }));
    const payload = { variants: [{ id: "v1", name: "קטן", price_agorot: null, in_stock: true }] };
    const newer = [{ ...opened[0], in_stock: false }];
    result.current.saved(payload, { data: { variants: newer } });
    expect(result.current.add(payload).seen).toEqual({ variants: opened });
  });

  it("the order of a selection, and an offer's own dates, are not a change", () => {
    const opened = { delivery_excluded_cities: ["עכו", "חיפה"], active_offer: { id: "o1", offer_type: "gift", gift: "לחם", starts_at: "2026-01-01" } };
    const { result } = renderHook(() => useSeen(opened));
    const payload = { delivery_excluded_cities: ["חיפה", "עכו"], active_offer: { offer_type: "gift", gift: "לחם" } };
    const newer = { delivery_excluded_cities: ["עכו", "חיפה", "צפת"], active_offer: { ...opened.active_offer, gift: "עוגה" } };
    result.current.saved(payload, { data: newer });
    expect(result.current.add(payload).seen).toEqual(opened);
  });

  it("saved gives the payload as stored, so the form shows a value somebody else wrote", () => {
    const { result } = renderHook(() => useSeen({ phone: "1", website: null }));
    const stored = result.current.saved({ phone: "2", website: "", extra: 1 }, { data: { phone: "2", website: "w", id: 9 } });
    expect(stored).toEqual({ phone: "2", website: "w", extra: 1 });
  });

  it("a form that re-seeds itself moves on with its seed, and only then", () => {
    const { result, rerender } = renderHook(({ record }) => useSeen(record, record.name), {
      initialProps: { record: { name: "א", phone: "1" } },
    });
    rerender({ record: { name: "א", phone: "2" } });
    expect(result.current.add({ phone: "3" }).seen).toEqual({ phone: "1" });
    rerender({ record: { name: "ב", phone: "2" } });
    expect(result.current.add({ phone: "3" }).seen).toEqual({ phone: "2" });
  });

  it("the record of a later render is ignored until the form is opened again", () => {
    const { result, rerender } = renderHook(({ record }) => useSeen(record), {
      initialProps: { record: { name: "א" } },
    });
    rerender({ record: { name: "ב" } });
    expect(result.current.add({ name: "ג" }).seen).toEqual({ name: "א" });
    result.current.open({ name: "ב" });
    expect(result.current.add({ name: "ג" }).seen).toEqual({ name: "ב" });
  });
});
