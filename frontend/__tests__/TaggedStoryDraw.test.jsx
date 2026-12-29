/**
 * MEH-4467 — the tagged story (components/admin/tagged-story-draw.js).
 * Every design × (short name, long name, no city, many categories): the words
 * stay clear of each other and inside Instagram's safe band, and the @handle is
 * printed where the server tags it. No photo → nothing is drawn.
 * jsdom has no canvas, so a recording context measures by letter count.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import SHARED from "@/lib/server-constants.json";
import { STORY_DESIGNS, drawTaggedStory } from "@/components/admin/tagged-story-draw";
import { STORY_SAFE_BOTTOM } from "@/components/StoryCardCanvas";

const LETTER = 0.55; // a letter's width as a share of the font size
const SAFE_TOP = 250;
const SAFE_SIDE = 60;

const recorder = () => {
  const texts = [];
  const state = { font: "10px x" };
  const size = () => parseFloat(state.font.split(" ").find((part) => part.endsWith("px")));
  const width = (t) => t.replace(/[\u2066\u2069]/g, "").length * size() * LETTER;
  const ctx = new Proxy(state, {
    get: (o, k) => {
      if (k === "measureText") return (t) => ({ width: width(t) });
      if (k === "fillText") return (t, x, y) => texts.push({ t, x, y, size: size(), w: width(t) });
      return k in o ? o[k] : () => {};
    },
  });
  return { ctx, texts };
};

let photoLoads;
beforeEach(() => {
  photoLoads = true;
  vi.stubGlobal(
    "Image",
    class {
      width = 1080;
      height = 1350;
      set src(_url) {
        queueMicrotask(() => (photoLoads ? this.onload() : this.onerror()));
      }
    },
  );
});
afterEach(() => vi.unstubAllGlobals());

const story = (over = {}) => ({
  photoUrl: "https://res.cloudinary.com/x/image/upload/a.jpg",
  name: "דבש הרמה",
  city: "קדמת צבי",
  categories: ["דבש"],
  handle: "dvash_harama",
  kicker: "בית עסק חדש במהמקור",
  ...over,
});

const draw = async (over, design) => {
  const { ctx, texts } = recorder();
  const canvas = { getContext: () => ctx };
  const ok = await drawTaggedStory(canvas, story(over), design);
  return { ok, texts, canvas };
};

const CASES = {
  short: {},
  long: { name: "טעם של בית – המטבח של כרמלה בצלאל מהרי ירושלים", categories: ["בישול לפי הזמנה", "עוגות וקינוחים"] },
  "no city": { city: null },
  "many categories": { city: "בנימינה-גבעת עדה", categories: ["שמנים", "קוסמטיקה טבעית", "ירקות", "פירות"] },
};

describe.each([0, 1, 2])("design %i", (design) => {
  it.each(Object.keys(CASES))("%s: every line fits and none touches the next", async (key) => {
    const { ok, texts, canvas } = await draw(CASES[key], design);
    expect(ok).toBe(true);
    expect([canvas.width, canvas.height]).toEqual([1080, 1920]);
    texts.forEach((l) => {
      expect(l.y - l.size).toBeGreaterThan(SAFE_TOP);
      expect(l.y).toBeLessThan(STORY_SAFE_BOTTOM);
    });
    // The words on the right: label, name, city · categories, @handle.
    const words = texts.filter((l) => l.x > 540 && l.t);
    expect(words[words.length - 1].t).toContain("@dvash_harama");
    words.forEach((l) => expect(l.x - l.w).toBeGreaterThanOrEqual(SAFE_SIDE));
    for (let i = 1; i < words.length; i += 1) {
      expect(words[i].y - words[i - 1].y).toBeGreaterThanOrEqual(words[i].size);
    }
  });

  it("prints the handle on the spot the server tags", async () => {
    const { texts } = await draw({}, design);
    const handle = texts.find((l) => l.t.includes("@dvash_harama"));
    const tag = { x: SHARED.story_tag.x * 1080, y: SHARED.story_tag.y * 1920 };
    expect(tag.x).toBeLessThan(handle.x);
    expect(tag.x).toBeGreaterThan(handle.x - handle.w);
    expect(Math.abs(handle.y - tag.y)).toBeLessThan(handle.size);
  });
});

describe("drawTaggedStory", () => {
  it("has three designs, and goes round", async () => {
    expect(STORY_DESIGNS).toBe(3);
    const [first, fourth] = [await draw({}, 0), await draw({}, 3)];
    expect(fourth.texts).toEqual(first.texts);
  });

  it("a photo that does not load draws nothing", async () => {
    photoLoads = false;
    const { ok, texts } = await draw({}, 0);
    expect(ok).toBe(false);
    expect(texts).toEqual([]);
  });
});
