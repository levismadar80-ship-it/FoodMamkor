/**
 * An error toast about a write leaves when that same write is sent again and
 * saved: «שגיאה בשליחה. נסו שוב» stood beside «תודה» on about 20 screens.
 * Through the real client, so no call site has to do anything.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

/** @type {typeof import("@/lib/api").default} */
let api;
/** @type {typeof import("@/lib/toast")} */
let toast;

beforeEach(async () => {
  vi.resetModules();
  api = (await import("@/lib/api")).default;
  toast = await import("@/lib/toast");
});

const saves = async (/** @type {any} */ config) => ({ data: {}, status: 200, headers: {}, config });
const refuses = async (/** @type {any} */ config) => {
  throw Object.assign(new Error("400"), { config, response: { status: 400, data: {}, headers: {} } });
};
/** Send, and tell the person the way every form does. */
async function send(/** @type {any} */ adapter, { method = "post", url = "/reports", data = /** @type {any} */ ({}), error = "שגיאה בשליחה", done = "תודה" } = {}) {
  try {
    await api.request({ method, url, data, adapter });
    if (done) toast.showToast.success(done);
  } catch {
    toast.showToast.error(error);
  }
  await new Promise((r) => setTimeout(r, 5));
}
const shown = () => toast.getToasts().map((t) => t.message);

describe("an error leaves when the same write is saved", () => {
  it("shows only the success after a failed send was sent again", async () => {
    await send(refuses);
    expect(shown()).toEqual(["שגיאה בשליחה"]);
    await send(saves);
    expect(shown()).toEqual(["תודה"]);
  });

  it("closes it also where the success is told inside the button", async () => {
    await send(refuses);
    await send(saves, { done: "" });
    expect(shown()).toEqual([]);
  });

  it("keeps the error when a different write was saved", async () => {
    await send(refuses, { url: "/producers/me/products/1", method: "put" });
    await send(saves, { url: "/producers/me/products/2", method: "put" });
    await send(saves, { url: "/producers/me/products/1", method: "delete" });
    expect(shown()).toContain("שגיאה בשליחה");
  });

  it("keeps the error when other fields were saved at the same address", async () => {
    const me = { url: "/producers/me", method: "put" };
    await send(refuses, { ...me, data: { opening_hours: {} } });
    await send(saves, { ...me, data: { logo_url: "a" }, done: "" });
    expect(shown()).toEqual(["שגיאה בשליחה"]);
    await send(saves, { ...me, data: { opening_hours: { sun: [] } }, done: "" });
    expect(shown()).toEqual([]);
  });

  it("keeps the error of one photo when another photo was saved", async () => {
    const photo = () => {
      const body = new FormData();
      body.append("file", new Blob(["x"]), "a.jpg");
      return { url: "/upload", data: body, done: "" };
    };
    await send(refuses, photo());
    await send(saves, photo());
    expect(shown()).toEqual(["שגיאה בשליחה"]);
  });

  it("keeps the error when a read of the same address came back", async () => {
    await send(refuses);
    await send(saves, { method: "get", done: "" });
    expect(shown()).toEqual(["שגיאה בשליחה"]);
  });

  it("keeps one sentence said for two writes until both were saved", async () => {
    await send(refuses, { url: "/a" });
    await send(refuses, { url: "/b" });
    await send(saves, { url: "/a", done: "" });
    expect(shown()).toEqual(["שגיאה בשליחה"]);
    await send(saves, { url: "/b", done: "" });
    expect(shown()).toEqual([]);
  });

  it("does not tie an error raised later, for another reason, to the write", async () => {
    await send(refuses, { error: "שגיאה בשליחה" });
    toast.showToast.error("הקובץ גדול מדי");
    await send(saves, { done: "" });
    expect(shown()).toEqual(["הקובץ גדול מדי"]);
  });
});
