/**
 * Refs MEH-4467: the browser and the server agree on when two town names are
 * one town. tests/fixtures/town_key_cases.json is read by tests/test_town_key.py
 * too; `server_only_same` (English names) is the server's alone.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { TOWN_OF_PART } from "@/data/cities";
// Renamed: the lint rule takes any findBy… for a screen query.
import { findByTown as rowOfTown, isInTown, townKey, townKeys } from "@/lib/town-key";

// A fixture, not source text: the same cases the backend test reads.
const cases = JSON.parse(readFileSync(resolve(__dirname, "../../tests/fixtures/town_key_cases.json"), "utf8"));

describe("one town, however it was spelled", () => {
  it.each(cases.same)("«%s» is «%s»", (one, other) => {
    expect(townKey(one)).toBe(townKey(other));
    expect(townKey(one)).not.toBe("");
  });
  it.each(cases.different)("«%s» is not «%s»", (one, other) => {
    expect(townKey(one)).not.toBe(townKey(other));
  });
});

describe("a neighbourhood and the town it is part of", () => {
  it.each(cases.part_of)("«%s» answers to «%s»", (part, town) => {
    expect(townKeys(part)).toContain(townKey(town));
  });
  it.each(cases.not_part_of)("«%s» does not answer to «%s»", (name, other) => {
    expect(townKeys(name)).not.toContain(townKey(other));
  });
  it.each(cases.part_of)("a shop in «%s» is in «%s», not the other way round", (part, town) => {
    expect(isInTown(part, town)).toBe(true);
    expect(isInTown(town, part)).toBe(false);
  });
  it("every neighbourhood is in the shared cases, so the server knows it too", () => {
    expect(Object.keys(TOWN_OF_PART).sort()).toEqual(cases.part_of.map(([part]) => part).sort());
  });
  it("its own row wins over its town's", () => {
    const areas = [{ city: "תל אביב-יפו" }, { city: "יפו" }];
    expect(rowOfTown(areas, (a) => a.city, "יפו")).toBe(areas[1]);
    expect(rowOfTown(areas, (a) => a.city, "תל אביב")).toBe(areas[0]);
    expect(rowOfTown(areas, (a) => a.city, "")).toBeUndefined();
  });
});
