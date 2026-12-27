/**
 * Module:   CreateOnce.test
 * Purpose:  A form sent again after its answer got lost carries the first
 *           try's key; other content, another address, or a settled send gets
 *           a new one.
 * Related:  lib/create-once.js, tests/test_create_once.py
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

import he from "@/messages/he.json";
import { createOnce } from "@/lib/create-once";
import { defaultCodeResolver } from "@/lib/errors";
import { forgetSendMemory } from "@/lib/send-once";

const LOST = new Error("Network Error");
const post = vi.fn();
const keys = () => post.mock.calls.map(([once]) => once.headers["Idempotency-Key"]);
const send = (sent) => createOnce("event", sent, post);

beforeEach(() => {
  localStorage.clear();
  forgetSendMemory();
  post.mockReset();
});

describe("createOnce", () => {
  it("hands the form's call a key and returns its answer", async () => {
    post.mockResolvedValue({ data: { id: "1" } });
    expect(await send({ title: "שוק" })).toEqual({ data: { id: "1" } });
    expect(keys()[0]).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("the same form after a lost answer keeps the key, and a new one starts once it was answered", async () => {
    post.mockRejectedValueOnce(LOST).mockResolvedValue({ data: {} });
    await expect(send({ title: "שוק" })).rejects.toBe(LOST);
    await send({ title: "שוק" });
    await send({ title: "שוק" });
    const [first, again, deliberate] = keys();
    expect(again).toBe(first);
    expect(deliberate).not.toBe(first);
  });

  it.each([
    ["the connection dropped", () => new Error("Network Error"), "create_unclear"],
    ["a plain server error", () => ({ response: { status: 502, data: "<html>" } }), "create_unclear"],
    ["a server error with its own words", () => ({ response: { status: 503, data: { detail: { code: "ai_off" } } } }), "ai_off"],
    ["a refusal", () => ({ response: { status: 409, data: { detail: { code: "cap_reached" } } } }), "cap_reached"],
  ])("%s: the form reads %s", async (_why, failure, code) => {
    post.mockRejectedValue(failure());
    await expect(send({})).rejects.toMatchObject({ response: { data: { detail: { code } } } });
  });

  it("the unclear answer has words of its own", () => {
    const word = (key) => key.split(".").reduce((at, part) => at?.[part], he.error);
    const t = Object.assign(word, { has: (key) => Boolean(word(key)) });
    expect(defaultCodeResolver(t)("create_unclear", {})).toBe(he.error.mapper.create_unclear);
  });

  it("other content or another business is another row", async () => {
    post.mockRejectedValue(LOST);
    for (const sent of [{ title: "x" }, { title: "y" }, { title: "x", producer_id: "b" }]) {
      await expect(send(sent)).rejects.toBe(LOST);
    }
    expect(new Set(keys()).size).toBe(3);
  });
});
