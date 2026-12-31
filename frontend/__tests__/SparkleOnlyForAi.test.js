/**
 * MEH-3652 follow-up (Sapir 22/12/2026): the sparkle icon reads as «AI» to
 * people, so it marks only places where AI really answers or writes. A screen
 * with no AI behind it (an empty dashboard card, a holiday shelf, a list of
 * experiences) gets an icon that says what the thing is.
 *
 * This guard walks every source file under app/, components/ and lib/ and
 * fails when one that is not on the list below imports Sparkle from Phosphor,
 * or when a holiday names it as its icon. A new AI feature adds its file here
 * with the reason.
 *
 * Controls: the matcher must see a known import line, and the walk must reach
 * a known AI file, so a broken matcher or an empty walk cannot pass as clean.
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { HOLIDAYS } from "../lib/holidays";

const ROOT = path.resolve(__dirname, "..");

// file → the AI behind its sparkle.
const AI_FILES = {
  "components/AssistantButton.jsx": "the button beside the search and the row in it that open the AI chat",
  "components/ChatWidget.jsx": "the desktop corner button that opens the AI chat",
  "components/ProducersFilterEmptyState.jsx": "«ask the assistant» after a search that found nothing opens the AI chat",
  "components/AccountSheet.jsx": "the account menu's row that opens the AI chat",
  "components/SupportContactSheet.jsx": "the help sheet's row that opens the owner's AI assistant",
  "components/producer/DashboardSearch.jsx": "the search's row that asks the owner's AI assistant",
  "components/owner-assistant/OwnerAssistant.jsx": "the owner's AI assistant",
  "components/owner-assistant/OwnerAssistantPanel.jsx": "the owner's AI assistant",
  "components/owner-assistant/OwnerAssistantNudge.jsx": "the owner's AI assistant",
  "components/CustomerQuestions.jsx": "the button that opens the owner's AI assistant to word an answer",
  "components/producer/AiAppearancesCard.jsx": "counts how often AI assistants showed the business",
  "app/[locale]/register/producer/steps/ImportEntry.jsx": "signup import: a menu photo or PDF is read with AI",
  "app/[locale]/producer/[id]/components/BusinessQuickFind.jsx": "«ask» opens the business page's AI chat",
  "app/[locale]/producer/[id]/components/BusinessChatPrompt.jsx": "the business page's AI chat",
  "app/[locale]/producer/dashboard/edit/cards/DescriptionCard.jsx": "AI writes the description",
};

// Also the SSR entry and the SparkleIcon alias that Phosphor exports.
const IMPORT = /import\s*\{[^}]*\bSparkle(?:Icon)?\b[^}]*\}\s*from\s*["']@phosphor-icons\/react(?:\/ssr)?["']/;

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (/\.(jsx?|tsx?)$/.test(entry.name)) out.push(full);
  }
  return out;
}

const files = ["app", "components", "lib"].flatMap((d) => walk(path.join(ROOT, d)));
const rel = (f) => path.relative(ROOT, f).split(path.sep).join("/");
const withSparkle = files.filter((f) => IMPORT.test(fs.readFileSync(f, "utf8"))).map(rel);

describe("the sparkle icon marks AI only", () => {
  it("controls: the matcher sees an import, and the walk reaches an AI file", () => {
    expect(IMPORT.test('import { X, Sparkle } from "@phosphor-icons/react";')).toBe(true);
    expect(IMPORT.test('import { SparkleIcon } from "@phosphor-icons/react/ssr";')).toBe(true);
    expect(IMPORT.test('import { SparkleX } from "@phosphor-icons/react";')).toBe(false);
    expect(withSparkle).toContain("app/[locale]/producer/[id]/components/BusinessChatPrompt.jsx");
  });

  it("no file without AI imports Sparkle", () => {
    const stray = withSparkle.filter((f) => !(f in AI_FILES));
    expect(stray, "Sparkle outside an AI feature: pick an icon that says what it is").toEqual([]);
  });

  it("no holiday uses Sparkle as its icon", () => {
    for (const [key, h] of Object.entries(HOLIDAYS)) {
      expect(h.icon, `${key}.icon`).not.toBe("Sparkle");
    }
  });
});
