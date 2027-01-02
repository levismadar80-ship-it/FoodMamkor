/**
 * MEH-3068 — loading states come from two owners:
 *   - a loading bar / box: <SkeletonBlock> (or a shaped skeleton) in
 *     components/Skeleton.jsx — the only file that may write the
 *     `skeleton-box` / `skeleton-pulse` classes of app/globals.css. Nobody
 *     writes Tailwind's `animate-pulse`: it is a second rhythm;
 *   - a button that works: components/ui/ButtonSpinner.jsx (ui/Button renders it
 *     too). Since 23/12 it is the logo's seeds lighting up, so no file at all
 *     may write `animate-spin`, a turning ring of its own.
 * Before 13/11: 35 hand-written pulse bars in 16 files (four colours) and six
 * hand-made spinners (an inline SVG, a spinning border, spinning Crosshair and
 * CircleNotch icons).
 *
 * EXEMPT is the one pulse that is not a loading placeholder.
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(__dirname, "..");
const DIRS = ["app", "components"];

const SKELETON_OWNER = "components/Skeleton.jsx";
const SPIN_OWNER = "components/ui/ButtonSpinner.jsx";
const EXEMPT_PULSE = {
  "components/ChatWidget.jsx": "the three typing dots while the assistant answers",
};

// MEH-4316: a loader made of SkeletonBlocks says when it is slow (`watch`).
// These stay quiet, each for its reason.
const QUIET = {
  "app/[locale]/cart/CartClient.jsx": "waits for the script, not for a request",
  "app/[locale]/home/HomeOrderAgain.jsx": "a strip the home page can do without",
  "components/ProducerStrip.jsx": "a strip the page can do without",
  "components/FridayDeliveryStrip.jsx": "a strip the page can do without",
  "app/[locale]/map/MapClient.jsx": "the list beside the map speaks",
  "app/[locale]/map/components/MapPane.jsx": "the list beside the map speaks",
  "components/MiniMapLazy.jsx": "a small map inside a page",
  "components/HomepageMiniMap.jsx": "a small map inside a page",
  "components/HomepageMiniMapSkeleton.jsx": "a small map inside a page",
  "components/MapBottomSheet.jsx": "its list calls useSlowLoading",
  "components/CartReminderSetting.jsx": "one switch",
  "components/dashboard/orders/OrdersPushRow.jsx": "one switch",
};

// The same for a spinner drawn outside ui/Button and ui/Pressable.
const QUIET_SPINNER = {
  "components/PhotoField.jsx": "says the picture is uploading beside it",
  "app/[locale]/login/LoginClient.jsx": "says \"נכנסים\" beside it",
  "app/[locale]/register/producer/steps/ConsentSubmit.jsx": "says what it does beside it",
  "app/[locale]/home/HomeLocationControl.jsx": "waits for the location permission",
  "components/LocationQuickActions.jsx": "waits for the location permission",
  "components/PasskeyLoginButton.jsx": "waits for the person's finger or face",
  "app/[locale]/map/components/MapPane.jsx": "the list beside the map speaks",
  "components/PasswordInput.jsx": "a check beside the field, with its words",
  "components/ReviewPhotoPicker.jsx": "says the picture is uploading beside it",
};

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name === "node_modules" || e.name === "__tests__") continue;
      walk(p, out);
    } else if (/\.(jsx?|tsx?)$/.test(e.name) && !/\.(test|spec)\./.test(e.name)) {
      out.push(p);
    }
  }
  return out;
}

const files = DIRS.flatMap((d) => walk(path.join(ROOT, d))).map((p) => ({
  rel: path.relative(ROOT, p).split(path.sep).join("/"),
  src: fs.readFileSync(p, "utf8"),
}));
const byRel = Object.fromEntries(files.map((f) => [f.rel, f.src]));

describe("LoadingGuard (MEH-3068)", () => {
  it("scans a real corpus (control)", () => {
    expect(files.length).toBeGreaterThan(200);
    expect(byRel[SKELETON_OWNER]).toMatch(/skeleton-box/);
    expect(byRel[SKELETON_OWNER]).toMatch(/skeleton-pulse/);
    expect(byRel[SPIN_OWNER]).toMatch(/SEED_PATH/);
    expect(byRel[SPIN_OWNER]).toMatch(/button-spinner/);
    for (const f of Object.keys(EXEMPT_PULSE)) expect(byRel[f], `stale EXEMPT_PULSE line: ${f}`).toMatch(/animate-pulse/);
  });

  it("skeleton-box / skeleton-pulse only in Skeleton.jsx", () => {
    const offenders = files
      .filter((f) => f.rel !== SKELETON_OWNER)
      .filter((f) => /skeleton-(box|pulse)\b/.test(f.src))
      .map((f) => f.rel);
    expect(offenders).toEqual([]);
  });

  it("no animate-pulse on a loading placeholder", () => {
    const offenders = files
      .filter((f) => !EXEMPT_PULSE[f.rel])
      .filter((f) => /animate-pulse/.test(f.src))
      .map((f) => f.rel);
    expect(offenders).toEqual([]);
  });

  it("no turning ring anywhere", () => {
    const offenders = files
      .filter((f) => /animate-spin/.test(f.src))
      .map((f) => f.rel);
    expect(offenders).toEqual([]);
  });

  it("a loader made of SkeletonBlocks says when it is slow", () => {
    const blocks = files.filter((f) => f.rel !== SKELETON_OWNER && /<SkeletonBlock\b/.test(f.src));
    expect(blocks.length).toBeGreaterThan(20);
    const silent = blocks
      .filter((f) => !/<SkeletonBlock\b[^>]*\swatch\b|useSlowLoading\(/.test(f.src))
      .map((f) => f.rel);
    expect(silent.filter((rel) => !QUIET[rel])).toEqual([]);
    for (const rel of Object.keys(QUIET)) expect(byRel[rel]).toMatch(/<SkeletonBlock\b/);
  });

  it("a spinner that says nothing beside it says when it is slow", () => {
    const silent = files
      .filter((f) => f.rel !== SPIN_OWNER && /<ButtonSpinner\b/.test(f.src) && !/<SlowLoadingWatch\b/.test(f.src))
      .map((f) => f.rel);
    expect(silent.sort()).toEqual(Object.keys(QUIET_SPINNER).sort());
  });

  it("ui/Button's loading state is ButtonSpinner", () => {
    expect(byRel["components/ui/Button.jsx"]).toMatch(/<ButtonSpinner\b/);
  });
});
