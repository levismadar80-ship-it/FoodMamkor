/**
 * MEH-4467 — the tagged story (components/admin/tagged-story-draw.js).
 * The words (short name, long name, no city, many categories) stay clear of each
 * other, of the sun and of Instagram's own bars; the @handle is printed where
 * the server tags it; the fields fit what the business sells; and a missing
 * photo or sky draws nothing.
 * jsdom has no canvas, so a recording context measures by letter count. How it
 * looks is checked by eye on real renders, not here.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import SHARED from "@/lib/server-constants.json";
import { STORY_DESIGNS, drawTaggedStory, storyLayout } from "@/components/admin/tagged-story-draw";
import { sceneFor } from "@/components/admin/story-print/landscape";
import { KINDS } from "@/components/admin/story-print/poster-kinds";
import { doodlesOnPage } from "@/components/admin/story-print/sketch";
import { isTable } from "@/components/admin/story-print/table";
import { writeLines } from "@/components/admin/story-print/words";
import { STORY_SAFE_BOTTOM } from "@/components/StoryCardCanvas";

const LETTER = 0.55; // a letter's width as a share of the font size
const SAFE_TOP = 250;
const SAFE_SIDE = 60;
const SUN_TOP = 1088 - 350 - 92; // the tips of the rays
// The top of each photo, its ring included, where words stand over it: the
// stripes and the stamp. The others stand lower.
const PHOTO_TOPS = { 1: 594, 9: 665 };

const plain = (t) => t.replace(/[\u2066\u2068\u2069]/g, "");

const recorder = (texts = []) => {
  const state = { font: "10px x" };
  const size = () => parseFloat(state.font.split(" ").find((part) => part.endsWith("px")));
  const ctx = new Proxy(state, {
    get: (o, k) => {
      if (k === "measureText") return (t) => ({ width: plain(t).length * size() * LETTER });
      if (k === "fillText") return (t) => texts.push(plain(t));
      if (k === "getImageData" || k === "createImageData") {
        return (...a) => {
          const [w, h] = a.slice(-2);
          return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) };
        };
      }
      if (["createLinearGradient", "createRadialGradient", "createPattern"].includes(k)) return () => ({ addColorStop() {}, setTransform() {} });
      return k in o ? o[k] : () => {};
    },
  });
  return { ctx, texts };
};

const story = (over = {}) => ({
  photoUrl: "https://res.cloudinary.com/x/image/upload/a.jpg",
  name: "דבש הרמה",
  city: "קדמת צבי",
  categories: ["דבש"],
  handle: "dvash_harama",
  kicker: "בית עסק חדש במהמקור",
  ...over,
});

const CASES = {
  short: {},
  long: { name: "טעם של בית – המטבח של כרמלה בצלאל מהרי ירושלים", categories: ["בישול לפי הזמנה", "עוגות וקינוחים"] },
  "no city": { city: null },
  "no city and no category": { city: null, categories: [] },
  "many categories": { city: "בנימינה-גבעת עדה", categories: ["שמנים", "קוסמטיקה טבעית", "ירקות", "פירות"] },
  "the longest handle": { handle: "a".repeat(30) },
};

const SKETCH_AT = 4;
const DESIGNS = Array.from({ length: STORY_DESIGNS }, (_, design) => design);

describe("storyLayout", () => {
  it.each(Object.keys(CASES).flatMap((key) => DESIGNS.map((design) => [key, design])))("%s, design %i: every line fits and none touches the next", (key, design) => {
    const at = storyLayout(recorder().ctx, story(CASES[key]), design);
    const above = [at.kicker, ...at.name, at.meta];
    [...above, at.handle].forEach((l) => {
      const half = (plain(l.text).length * l.size * LETTER) / 2;
      expect(l.x - half).toBeGreaterThanOrEqual(SAFE_SIDE);
      expect(l.x + half).toBeLessThanOrEqual(1080 - SAFE_SIDE);
      expect(l.y - l.size).toBeGreaterThan(SAFE_TOP);
      expect(l.y).toBeLessThan(STORY_SAFE_BOTTOM);
    });
    for (let i = 1; i < above.length; i += 1) {
      expect(above[i].y - above[i - 1].y).toBeGreaterThanOrEqual(above[i].size);
    }
    expect(at.meta.y).toBeLessThan(PHOTO_TOPS[design] ?? 674);
  });

  it("keeps the words of a landscape off the sun's rays", () => {
    const { ctx } = recorder();
    for (const key of Object.keys(CASES)) expect(storyLayout(ctx, story(CASES[key]), 0).meta.y).toBeLessThan(SUN_TOP);
  });

  it.each([
    ["טעם של בית הרים – כרמלה בצלאל", ["טעם של בית הרים", "כרמלה בצלאל"]],
    ["שיקוי (Shikui Herbals)", ["שיקוי", "Shikui Herbals"]],
  ])("%s breaks at the dash or the brackets, and drops them", (name, lines) => {
    expect(storyLayout(recorder().ctx, story({ name })).name.map((l) => l.text)).toEqual(lines);
  });

  it.each(DESIGNS)("design %i prints the handle on the spot the server tags", (design) => {
    const { handle } = storyLayout(recorder().ctx, story(), design);
    expect(plain(handle.text)).toBe("@dvash_harama");
    expect(handle.x).toBe(SHARED.story_tag.x * 1080);
    expect(Math.abs(handle.y - SHARED.story_tag.y * 1920)).toBeLessThan(handle.size);
  });

  it("tags the middle of the painted signs, which stand at 1536", () => {
    expect(SHARED.story_tag.y * 1920).toBe(1536);
  });
});

describe("doodlesOnPage", () => {
  it.each(Object.keys(KINDS))("%s: the two edges of the page never show one doodle twice in a row", (kind) => {
    const page = doodlesOnPage(KINDS[kind].doodles);
    expect(page).toHaveLength(16);
    // The spots go right, left, right, left down the page: 4, 6, 8, 10 and 5, 7, 9, 11.
    for (let i = 4; i < 10; i += 1) expect(page[i + 2]).not.toBe(page[i]);
  });
});

describe("sceneFor", () => {
  it.each([
    [["דבש"], "honey"],
    [["שמנים", "קוסמטיקה טבעית"], "olives"],
    [["ירקות", "פירות"], "crops"],
    [["פירות"], "orchard"],
    [["לחמים ואפייה", "עוגות וקינוחים"], "bread"],
    [["גבינות ומוצרי חלב"], "goats"],
    [["עוגות וקינוחים", "דבש"], "cakes"],
    [["שוקולד וממתקים בוטיק"], "cakes"],
    [["בישול לפי הזמנה"], "kitchen"],
    [["מוצרים מוכנים"], "kitchen"],
    [["מותססים וכבושים"], "pickles"],
    [["ביצים"], "hens"],
    [["בשר"], "pasture"],
    [["יין, בירה ומשקאות"], "drinks"],
    [["תבלינים וצמחי תיבול"], "lavender"],
    [["צמחי מרפא ותוספים"], "lavender"],
    [["סבונים טבעיים"], "care"],
    [["נרות וארומה"], "care"],
    [["דגים"], "market"],
    [[], "market"],
  ])("%j → %s", (categories, scene) => expect(sceneFor(categories)).toBe(scene));

  it("keeps the fields for those who grow or raise their food", () => {
    const onTable = (category) => isTable(sceneFor([category]));
    expect(["ירקות", "פירות", "שמנים", "דבש", "גבינות", "ביצים", "בשר", "צמחי מרפא"].filter(onTable)).toEqual([]);
    const makers = ["לחמים ואפייה", "עוגות", "בישול לפי הזמנה", "מוצרים מוכנים", "כבושים", "יין", "סבונים", "אחר"];
    expect(makers.filter(onTable)).toEqual(makers);
  });

  it("shows no animals for a vegan business", () => {
    expect(sceneFor(["ביצים", "בשר"], true)).toBe("market");
    expect(sceneFor(["גבינות ומוצרי חלב"], true)).toBe("market");
    expect(sceneFor(["גבינות ומוצרי חלב", "דבש"], true)).toBe("honey");
  });
});

describe("drawTaggedStory", () => {
  let missing;
  let loaded;
  let written; // on every canvas: a landscape writes on the plate of each ink
  const newCanvas = document.createElement.bind(document);
  beforeEach(() => {
    [missing, loaded, written] = ["", [], []];
    vi.stubGlobal(
      "Image",
      class {
        width = 1080;
        height = 1350;
        set src(url) {
          loaded.push(url);
          queueMicrotask(() => (missing && url.includes(missing) ? this.onerror() : this.onload()));
        }
      },
    );
    vi.stubGlobal(
      "Path2D",
      class {
        constructor() {
          return new Proxy({}, { get: () => () => {} });
        }
      },
    );
    vi.spyOn(document, "createElement").mockImplementation((tag, ...rest) =>
      tag === "canvas" ? { getContext: () => recorder(written).ctx } : newCanvas(tag, ...rest),
    );
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const draw = async (design, over) => {
    const { ctx, texts } = recorder();
    const canvas = { getContext: () => ctx };
    return { ok: await drawTaggedStory(canvas, story(over), design), texts, canvas };
  };

  it("goes round: after the last design comes the first, under the same sky", async () => {
    await draw(0);
    await draw(STORY_DESIGNS);
    const skies = loaded.filter((url) => url.startsWith("/story-skies/"));
    expect(skies).toHaveLength(2);
    expect(skies[1]).toBe(skies[0]);
  });

  it.each(["ירקות", "פירות", "שמנים", "חלב", "לחמים", "עוגות", "בישול", "כבושים", "ביצים", "בשר", "יין", "תבלינים", "סבונים", "אחר"])(
    "draws the landscape or the table, the goods and the doodles of %s",
    async (category) => {
      for (const design of [0, 1, SKETCH_AT]) expect((await draw(design, { categories: [category] })).ok).toBe(true);
    },
  );

  it.each(DESIGNS)("design %i fills the story, and writes the name and the handle that is tagged", async (design) => {
    const { ok, canvas, texts } = await draw(design);
    expect(ok).toBe(true);
    expect([canvas.width, canvas.height]).toEqual([1080, 1920]);
    expect([...texts, ...written]).toEqual(expect.arrayContaining(["דבש הרמה", "@dvash_harama"]));
  });

  it("keeps the direction of a Latin name, so its full stop stays at the end", () => {
    const raw = [];
    writeLines({ fillText: (text) => raw.push(text) }, [{ text: "Joe's Farm Co.", x: 0, y: 0, size: 50, weight: 700 }]);
    expect(raw).toEqual(["\u2068Joe's Farm Co.\u2069"]);
  });

  it.each([
    ["a meat farm gets its fields in place of the doodles", { categories: ["בשר"] }, 1],
    ["a vegan business in the meat category keeps the doodles", { categories: ["בשר"], vegan: true }, 0],
    ["a dairy keeps the doodles", { categories: ["גבינות"] }, 0],
  ])("%s", async (_, over, skies) => {
    expect((await draw(SKETCH_AT, over)).ok).toBe(true);
    expect(loaded.filter((url) => url.startsWith("/story-skies/"))).toHaveLength(skies);
  });

  it.each(["res.cloudinary.com", "story-skies"])("draws nothing when %s does not load", async (part) => {
    missing = part;
    const { ok, texts } = await draw(0);
    expect(ok).toBe(false);
    expect(texts).toEqual([]);
  });

  it("loads its letters under a name the page has no face for (Latin fell back to the system font)", async () => {
    const names = [];
    vi.stubGlobal(
      "FontFace",
      class {
        constructor(name) {
          names.push(name.toLowerCase());
        }
        load() {
          return Promise.resolve();
        }
      },
    );
    await draw(0);
    expect(names).toContain("story rubik");
    expect(names).not.toContain("story hand");
    await draw(SKETCH_AT);
    expect(names).toContain("story hand");
    await draw(8);
    expect(names).toContain("story suez");
    expect(names).not.toContain("rubik"); // app/fonts.js, Hebrew only
  });

  it("draws nothing with no 2D context", async () => {
    expect(await drawTaggedStory({ getContext: () => null }, story(), 0)).toBe(false);
  });
});
