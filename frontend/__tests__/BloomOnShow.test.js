// The flower opens over a confirmation that appears after something succeeded
// (MEH-4467): a reserved bag, a joined group, a sign-up.
import { afterEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

const play = vi.hoisted(() => vi.fn());
vi.mock("@/lib/save-bloom", () => ({ playSaveBloom: play }));
const { bloomOnShow } = await import("@/lib/bloom-on-show");

const frame = () => new Promise((done) => requestAnimationFrame(() => done(undefined)));
const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");

describe("bloomOnShow", () => {
  afterEach(() => { play.mockClear(); document.body.replaceChildren(); });

  it("plays the logo's flower over a box that is on the page", async () => {
    const box = document.body.appendChild(document.createElement("p"));
    bloomOnShow(box);
    await frame();
    expect(play).toHaveBeenCalledExactlyOnceWith(box, { variant: "flower" });
  });

  it("plays nothing when the box is taken away, or was gone before the frame", async () => {
    bloomOnShow(null);
    bloomOnShow(document.createElement("p"));
    await frame();
    expect(play).not.toHaveBeenCalled();
  });

  it("each confirmation passes it only for what happened a moment ago", () => {
    expect(read("components/rescue/RescueConfirmation.jsx")).toContain("justReserved ? bloomOnShow : undefined");
    expect(read("components/group-buy/GroupBuyMemberPanel.jsx")).toContain("justJoined ? joinedJustNow : undefined");
    expect(read("components/RegistrationCta.jsx")).toContain('done === "registered" ? <span ref={bloomOnShow}>');
  });
});
