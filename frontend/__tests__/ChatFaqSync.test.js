import { describe, it, expect, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

vi.mock("@/lib/api", () => ({ default: {} }));

import he from "../messages/he.json";
import { buildChatFaq, FAQ_LEFT_OUT } from "../lib/chat-faq";
import { businessHelp } from "../lib/help-topics";
import { HUB_FAQ } from "../lib/hub-faq";

// Sapir 26/12: what the help page answers, the assistant answers, in the same
// words. WRITE_CHAT_KNOWLEDGE=1 regenerates the file the backend reads.
describe("chat help-page knowledge", () => {
  const FAQ_FILE = path.resolve(__dirname, "../../backend/app/data/chat_faq.json");
  const { items } = buildChatFaq(he);
  const byId = Object.fromEntries(items.map((i) => [i.id, i]));

  it("backend copy equals what the help page shows", () => {
    const expected = JSON.stringify(buildChatFaq(he), null, 2) + "\n";
    if (process.env.WRITE_CHAT_KNOWLEDGE) fs.writeFileSync(FAQ_FILE, expected);
    expect(fs.readFileSync(FAQ_FILE, "utf8")).toBe(expected);
  });

  it("carries every question of the help page, but the one with amounts", () => {
    const shown = [
      ...Object.entries(HUB_FAQ).flatMap(([hub, { keys }]) => keys.map((k) => `${hub}.${k}`)),
      ...businessHelp().flatMap((g) => g.topics.map((topic) => topic.id)),
    ];
    expect(shown.filter((id) => !byId[id])).toEqual([...FAQ_LEFT_OUT]);
  });

  it("holds finished sentences: no slot to fill, no tag, no missing text", () => {
    for (const { id, q, a } of items) {
      expect(q, id).toBeTruthy();
      expect(a, id).toBeTruthy();
      expect(q + a, id).not.toMatch(/[{}<>]|undefined/);
    }
  });

  it("marks every answer about the pilot bags, and gives a page only from the list", () => {
    const aboutBags = items.filter((i) => /סלי? הפתעה/.test(i.q + i.a));
    expect(aboutBags.filter((i) => i.flag !== "rescue_bags").map((i) => i.id)).toEqual([]);
    expect(byId["rescue.contents"].flag).toBe("rescue_bags");
    expect(byId["business.home"].flag).toBe("rescue_bags");
    expect(byId["shoppers.my_area"].path).toBe("/recommend");
    expect(byId["groupBuys.miss"].flag).toBeUndefined();
  });
});
