import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SITE_PROMPT_IDS, siteChatPrompts, sitePromptKey } from "@/lib/site-chat-prompts";
import { rootClientMessages } from "@/lib/client-messages";
import he from "@/messages/he.json";
import en from "@/messages/en.json";

const read = (file) => readFileSync(join(process.cwd(), "../backend/app", file), "utf8");
const knowledge = ["services/chat_shared.py", "services/chat_site_knowledge.py"].map(read).join("\n");
// MEH-4821: the written answers and the help page's are data files.
const answers = ["chat_answers.json", "chat_faq.json"].flatMap((file) => JSON.parse(read(`data/${file}`)).items);
// Answered by a question of the help page that is worded another way.
const ANSWERED_BY = { approval_time: "business.time", group_buy: "groupBuys.what" };

const words = (messages, id) => sitePromptKey(id).split(".").reduce((node, key) => node?.[key], messages);

describe("the site assistant's suggested questions", () => {
  it.each(["/", "/producers", "/producers/region/north", "/map", "/favorites", "/events", "/experiences/1", "/group-buys", "/cart", "/join/pricing", "/about", null])(
    "%s offers three different questions",
    (path) => expect(new Set(siteChatPrompts(path)).size).toBe(3),
  );

  it("fits the page, and a similar address is not mistaken for it", () => {
    expect(siteChatPrompts("/group-buys/7")[0]).toBe("group_buy");
    expect(siteChatPrompts("/join/pricing")[0]).toBe("business_cost");
    expect(siteChatPrompts("/eventsfoo")).toBe(siteChatPrompts("/"));
  });

  // The chat is mounted by the site layout, so it reads only what that ships.
  it("has words for every question on every page, in both languages, and no words left over", () => {
    for (const messages of [he, en].map(rootClientMessages)) {
      expect(SITE_PROMPT_IDS.filter((id) => !words(messages, id))).toEqual([]);
      const used = SITE_PROMPT_IDS.map(sitePromptKey);
      expect(Object.keys(messages.chat.prompts).filter((id) => !used.includes(`chat.prompts.${id}`))).toEqual([]);
    }
  });

  it("only offers what the assistant can answer", () => {
    const answered = (id) => {
      const question = words(he, id).replace(/\?$/, "");
      return (
        Boolean(he.chat.answers[id]) || // answered from the messages file
        answers.some((item) => item.id === ANSWERED_BY[id] || item.q.replace(/\?$/, "") === question) ||
        knowledge.includes(`**${question}`)
      );
    };
    expect(SITE_PROMPT_IDS.filter((id) => !answered(id))).toEqual([]);
  });
});
