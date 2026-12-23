/**
 * MEH-953 — our own map background: the address and zooms the maps ask for,
 * the switch to OpenStreetMap when ours do not load, and the Worker that
 * serves a tile out of a pack file.
 */
import { describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { OSM_BASEMAP, basemapWatch, ownBasemap } from "@/lib/basemap";
import BasemapTiles from "@/components/BasemapTiles";
import worker from "../../infra/cloudflare/image-cache/worker.js";
import { LANGS } from "../../scripts/map-tiles/langs.mjs";
import { MIN_ZOOM, covers, gridFor } from "../../scripts/map-tiles/coverage.mjs";

const layer = vi.hoisted(() => ({ handlers: null }));
vi.mock("react-leaflet", () => ({
  TileLayer: ({ url, attribution, eventHandlers }) => {
    layer.handlers = eventHandlers;
    return <div data-testid="tiles" data-url={url} data-credit={attribution} />;
  },
}));

const mount = (locale) =>
  render(
    <NextIntlClientProvider locale={locale} messages={{}}>
      <BasemapTiles />
    </NextIntlClientProvider>,
  );

describe("the background a map asks for", () => {
  it("has Hebrew names on the Hebrew site and English names on the English one", () => {
    expect(ownBasemap("he").url).toContain("/he/{z}/");
    expect(ownBasemap("en").url).toContain("/en/{z}/");
  });

  it.each(Object.keys(LANGS))("%s: asks only for zooms that were drawn", (lang) => {
    const { maxNativeZoom, minZoom, zoomOffset } = ownBasemap(lang).options;
    expect(maxNativeZoom + zoomOffset).toBe(LANGS[lang]);
    expect(minZoom + zoomOffset).toBe(MIN_ZOOM);
  });

  it.each([ownBasemap("he"), OSM_BASEMAP])("credits OpenStreetMap (ODbL)", ({ options }) => {
    expect(options.attribution).toContain("https://www.openstreetmap.org/copyright");
  });

  it("covers the country's corners at street level, and not the open sea", () => {
    const at = (lng, lat) => [15, Math.floor(((lng + 180) / 360) * 2 ** 15), Math.floor(((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * 2 ** 15)];
    const places = { metula: [35.578, 33.279], eilat: [34.95, 29.557], telAviv: [34.78, 32.08], golan: [35.77, 33.1], nitzana: [34.42, 30.88], arad: [35.21, 31.26] };
    for (const [name, [lng, lat]] of Object.entries(places)) expect([name, covers(...at(lng, lat))]).toEqual([name, true]);
    expect(covers(...at(33.5, 32.5))).toBe(false);
    expect(gridFor(15).w).toBeGreaterThan(100);
  });
});

describe("when our tiles do not load", () => {
  it("switches to OpenStreetMap", () => {
    mount("he");
    expect(screen.getByTestId("tiles").dataset.url).toContain("img.mehamakor.co.il/tiles/");
    act(() => layer.handlers.tileerror());
    expect(screen.getByTestId("tiles").dataset.url).toBe(OSM_BASEMAP.url);
    expect(screen.getByTestId("tiles").dataset.credit).toContain("OpenStreetMap");
  });

  it("one lost tile among loaded ones changes nothing", () => {
    const giveUp = vi.fn();
    const watch = basemapWatch(giveUp);
    watch.tileload();
    watch.tileload();
    watch.tileerror();
    expect(giveUp).not.toHaveBeenCalled();
  });

  it("gives up once, however many tiles fail", () => {
    const giveUp = vi.fn();
    const watch = basemapWatch(giveUp);
    for (let i = 0; i < 5; i += 1) watch.tileerror();
    expect(giveUp).toHaveBeenCalledTimes(1);
  });
});

// One pack with a single image at tile x=65, y=130: pack 1_2, slot 2*64+1.
function packBucket({ ready = true, fail = false } = {}) {
  const image = new TextEncoder().encode("RIFFimage");
  const pack = new Uint8Array(4096 * 8 + image.length);
  const slot = (130 % 64) * 64 + (65 % 64);
  new DataView(pack.buffer).setUint32(slot * 8, 4096 * 8, true);
  new DataView(pack.buffer).setUint32(slot * 8 + 4, image.length, true);
  pack.set(image, 4096 * 8);
  return {
    IMAGES: {
      async get(key, { range }) {
        if (fail) throw new Error("R2 down");
        if (key !== "tiles/v1/he/9/1_2.bin") return null;
        const part = pack.slice(range.offset, range.offset + range.length);
        return { arrayBuffer: async () => part.buffer };
      },
      head: async (key) => (ready && key === "tiles/v1/ready.txt" ? {} : null),
    },
  };
}
const ask = (path, env, method = "GET") => worker.fetch(new Request(`https://img.mehamakor.co.il${path}`, { method }), env);

describe("the Worker serves a tile out of its pack", () => {
  it("sends the image, cached for a year", async () => {
    const res = await ask("/tiles/v1/he/9/65/130.webp", packBucket());
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("image/webp");
    expect(res.headers.get("Cache-Control")).toContain("immutable");
    expect(await res.text()).toBe("RIFFimage");
  });

  it.each([
    ["a tile not drawn inside a pack", "/tiles/v1/he/9/66/130.webp"],
    ["a place with no pack at all", "/tiles/v1/he/9/300/300.webp"],
  ])("%s is plain land, so the map does not switch", async (_, path) => {
    const res = await ask(path, packBucket());
    expect(res.status).toBe(200);
    expect(new TextDecoder("latin1").decode(await res.arrayBuffer()).slice(8, 12)).toBe("WEBP");
  });

  it("a version that is not uploaded is a 404 nobody caches", async () => {
    const res = await ask("/tiles/v2/he/9/300/300.webp", packBucket());
    expect(res.status).toBe(404);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });

  it("storage down is a 503 nobody caches", async () => {
    const res = await ask("/tiles/v1/he/9/65/130.webp", packBucket({ fail: true }));
    expect(res.status).toBe(503);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });

  it("any other address under /tiles is not looked up", async () => {
    expect((await ask("/tiles/v1/ar/9/65/130.webp", packBucket())).status).toBe(404);
    expect((await ask("/tiles/v1/he/9/../130.webp", packBucket())).status).toBe(404);
  });
});
