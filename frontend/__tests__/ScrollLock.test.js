import { expect, it } from "vitest";
import { acquireScrollLock } from "@/lib/scroll-lock";

it.each([true, false])("keeps a layered document locked until its last release (map first: %s)", (mapFirst) => {
  const root = document.createElement("div");
  root.style.overflow = "auto";
  const releaseMap = acquireScrollLock(root);
  const releaseSheet = acquireScrollLock(root);
  expect(root.style.overflow).toBe("hidden");
  const [first, second] = mapFirst ? [releaseMap, releaseSheet] : [releaseSheet, releaseMap];
  first();
  first(); // duplicate cleanup is harmless
  expect(root.style.overflow).toBe("hidden");
  second();
  expect(root.style.overflow).toBe("auto");
});

it("tracks root and body independently and restores separately set axes", () => {
  const root = document.createElement("div");
  const body = document.createElement("div");
  root.style.overflowX = "clip";
  const releaseRoot = acquireScrollLock(root);
  const releaseBody = acquireScrollLock(body);
  releaseBody();
  expect(body.style.overflow).toBe("");
  expect(root.style.overflow).toBe("hidden");
  releaseRoot();
  expect(root.style.overflowX).toBe("clip");
  expect(root.style.overflowY).toBe("");
});
