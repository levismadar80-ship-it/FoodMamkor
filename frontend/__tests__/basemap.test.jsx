/**
 * MEH-953 — our own map background: the address and zooms the maps ask for,
 * the switch to OpenStreetMap when ours do not load, and the Worker that
 * serves a tile out of a pack file.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { OSM_BASEMAP, addBasemap, basemapWatch, nameMap, ownBasemap } from "@/lib/basemap";
import BasemapTiles from "@/components/BasemapTiles";
import worker from "../../infra/cloudflare/image-cache/worker.js";
import { LANGS } from "../../scripts/map-tiles/langs.mjs";
import { MIN_ZOOM, covers, gridFor } from "../../scripts/map-tiles/coverage.mjs";

const layer = vi.hoisted(() => ({ handlers: null, container: null }));
vi.mock("react-leaflet", () => ({
  useMap: () => ({ getContainer: () => layer.container }),
  TileLayer: ({ url, attribution, eventHandlers }) => {
    layer.handlers = eventHandlers;
    return <div data-testid="tiles" data-url={url} data-credit={attribution} />;
  },
}));

const mount = (locale) =>
  render(
    <NextIntlClientProvider locale={locale} messages={{ nav: { map: "מפה" } }}>
      <BasemapTiles />
    </NextIntlClientProvider>,
  );

describe("a map is a Tab stop, so it says what it is (MEH-4467)", () => {
  it("on every react-leaflet map", () => {
    layer.container = document.createElement("div");
    mount("he");
    expect(layer.container.getAttribute("role")).toBe("region");
    expect(layer.container.getAttribute("aria-label")).toBe("מפה");
  });

  it("and stays quiet when the map is already gone", () => {
    expect(() => nameMap(null, "מפה")).not.toThrow();
  });
});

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

  // Here and not in pytest: a PR that only changes VERSION runs no backend tests.
  it("is of the drawing the uptime check asks for", () => {
    const check = readFileSync(path.resolve(import.meta.dirname, "../../scripts/checks/smoke_production.py"), "utf8");
    const [, asked] = check.match(/^MAP_TILES = "(.+)"$/m);
    expect(ownBasemap("he").url.replace("{z}/{x}/{y}.webp", "14")).toBe(asked);
  });

  it.each([ownBasemap("he"), OSM_BASEMAP])("credits OpenStreetMap (ODbL)", ({ options }) => {
    expect(options.attribution).toContain("https://www.openstreetmap.org/copyright");
  });

  it("covers the country's corners at street level, and not the open sea", () => {
    const at = (lng, lat) => [15, Math.floor(((lng + 180) / 360) * 2 ** 15), Math.floor(((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * 2 ** 15)];
    const places = { metula: [35.578, 33.279], eilat: [34.95, 29.557], telAviv: [34.78, 32.08], golan: [35.77, 33.1], nitzana: [34.42, 30.88], arad: [35.21, 31.26] };
    for (const [name, [lng, lat]] of Object.entries(places)) expect([name, covers(...at(lng, lat))]).toEqual([name, true]);
    expect(covers(...at(33.5, 32.5))).toBe(false);
    // Where a whole country still fits on a wide screen the sea is drawn too.
    expect(covers(11, Math.floor(((34.4 + 180) / 360) * 2 ** 11), gridFor(11).y0 + 2)).toBe(true);
    expect(gridFor(15).w).toBeGreaterThan(100);
  });
});

/** One batch as Leaflet reports it: the tiles, then `load`. */
function settle(watch, came, lost) {
  for (let i = 0; i < lost; i += 1) watch.tileerror();
  for (let i = 0; i < came; i += 1) watch.tileload();
  watch.load();
}

describe("when our tiles do not load", () => {
  it("switches to OpenStreetMap", () => {
    mount("he");
    expect(screen.getByTestId("tiles").dataset.url).toContain("img.mehamakor.co.il/tiles/");
    act(() => settle(layer.handlers, 0, 2));
    expect(screen.getByTestId("tiles").dataset.url).toBe(OSM_BASEMAP.url);
    expect(screen.getByTestId("tiles").dataset.credit).toContain("OpenStreetMap");
  });

  it.each([
    ["the first tile to settle fails and the rest come", [[5, 1]], 0],
    ["one tile after a good view fails", [[6, 0], [0, 1]], 0],
    ["the only tile of a small map fails", [[0, 1]], 1],
    ["ours go down after many good views", [[40, 0], [0, 2]], 1],
    ["every view fails: once, not again", [[0, 5], [0, 5]], 1],
  ])("%s", (_, batches, switches) => {
    const giveUp = vi.fn();
    const watch = basemapWatch(giveUp);
    for (const [came, lost] of batches) settle(watch, came, lost);
    expect(giveUp).toHaveBeenCalledTimes(switches);
  });

  it("does not wait for a slow batch when the first three fail", () => {
    const giveUp = vi.fn();
    const watch = basemapWatch(giveUp);
    watch.tileerror();
    watch.tileerror();
    expect(giveUp).not.toHaveBeenCalled();
    watch.tileerror();
    expect(giveUp).toHaveBeenCalledTimes(1);
  });

  it("/map: a real Leaflet map swaps the layer and keeps one credit", async () => {
    const { default: L } = await import("leaflet");
    const map = L.map(document.createElement("div")).setView([32, 35], 8);
    addBasemap(L, map, "he");
    const layers = () => {
      const urls = [];
      map.eachLayer((l) => urls.push(l));
      return urls;
    };
    expect(layers().map((l) => l._url)).toEqual([ownBasemap("he").url]);
    const [own] = layers();
    settle({ tileerror: () => own.fire("tileerror"), load: () => own.fire("load") }, 0, 2);
    // Leaflet reads the layer's map once more after `load`; null crashed it.
    expect(own._map).toBe(map);
    await Promise.resolve();
    expect(layers().map((l) => l._url)).toEqual([OSM_BASEMAP.url]);
    expect(map.attributionControl.getContainer().textContent.match(/OpenStreetMap/g)).toHaveLength(1);
    map.remove();
  });
});

// One pack with a single image at tile x=65, y=130: pack 1_2, slot 2*64+1.
function packBucket({ ready = "en/5/0_0.bin\nhe/9/1_2.bin\nhe/9/3_3.bin\n", fail = false } = {}) {
  const image = new TextEncoder().encode("RIFFimage");
  const pack = new Uint8Array(4096 * 8 + image.length);
  const slot = (130 % 64) * 64 + (65 % 64);
  new DataView(pack.buffer).setUint32(slot * 8, 4096 * 8, true);
  new DataView(pack.buffer).setUint32(slot * 8 + 4, image.length, true);
  pack.set(image, 4096 * 8);
  return {
    IMAGES: {
      get: vi.fn(async (key, { range } = {}) => {
        if (fail) throw new Error("R2 down");
        if (key === "tiles/v1/ready.txt") return ready && { text: async () => ready };
        if (key !== "tiles/v1/he/9/1_2.bin") return null;
        const part = pack.slice(range.offset, range.offset + range.length);
        return { arrayBuffer: async () => part.buffer };
      }),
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

  it.each([
    ["a version that is not uploaded", "/tiles/v2/he/9/65/130.webp", {}],
    ["a tile that is up while its version is still uploading", "/tiles/v1/he/9/65/130.webp", { ready: null }],
  ])("%s is a 404 nobody caches", async (_, path, bucket) => {
    const res = await ask(path, packBucket(bucket));
    expect(res.status).toBe(404);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });

  it.each([
    ["storage down", "/tiles/v1/he/9/65/130.webp", { fail: true }],
    ["a listed pack whose upload failed", "/tiles/v1/he/9/200/200.webp", {}],
  ])("%s is a 503 nobody caches", async (_, path, bucket) => {
    const res = await ask(path, packBucket(bucket));
    expect(res.status).toBe(503);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });

  it.each(["ar/9/65/130.webp", "he/9/65/130.png", "he/4/1/1.webp", "he/16/1/1.webp", "he/9/512/130.webp", "he/9/65/512.webp"])(
    "/tiles/v1/%s is not looked up",
    async (path) => {
      const env = packBucket();
      expect((await ask(`/tiles/v1/${path}`, env)).status).toBe(404);
      expect(env.IMAGES.get).not.toHaveBeenCalled();
    },
  );

  describe("with Cloudflare's edge cache", () => {
    afterEach(() => vi.unstubAllGlobals());

    it("reads storage once per tile, and keeps no failure", async () => {
      const kept = new Map();
      vi.stubGlobal("caches", { default: { match: async (r) => kept.get(r.url)?.clone(), put: async (r, res) => kept.set(r.url, res) } });
      const ctx = { waitUntil: vi.fn() };
      const env = packBucket();
      const get = (path) => worker.fetch(new Request(`https://img.mehamakor.co.il/tiles/v1/${path}`), env, ctx);
      await get("he/9/65/130.webp");
      const reads = env.IMAGES.get.mock.calls.length;
      expect(await (await get("he/9/65/130.webp?a=1")).text()).toBe("RIFFimage");
      expect(env.IMAGES.get).toHaveBeenCalledTimes(reads);
      await get("he/9/200/200.webp");
      expect(kept.size).toBe(1);
    });
  });
});
