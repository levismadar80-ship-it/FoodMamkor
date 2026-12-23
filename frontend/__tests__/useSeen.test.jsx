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
