/**
 * MEH-4467 — every place that sends a person's text or file to Anthropic's
 * model says so beside the box, or says here why it does not.
 *
 * The two chats had a line since MEH-1981; eleven tools added after them had
 * none, because nothing asked. This table does: a backend file that calls the
 * model and has no row fails, and so does a row whose screen lost its line.
 *
 * What it cannot see: which kind a screen shows, a second screen that starts
 * to use a listed backend file (the rule-5a reviewer reads both), and a model
 * reached without the SDK's `messages.*` calls.
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

const FRONTEND = path.join(import.meta.dirname, "..");
const BACKEND = path.join(FRONTEND, "..", "backend", "app");
const CARDS = "app/[locale]/producer/dashboard/edit/cards";

/** backend file → the screens that carry a line, or the reason there is none. */
const CALLERS = {
  "routers/chat.py": { screens: ["components/ChatWidget.jsx"] },
  "services/chat_intent_router.py": { screens: ["components/ChatWidget.jsx"] },
  "services/owner_assistant_turn.py": { screens: ["components/owner-assistant/OwnerAssistantPanel.jsx"] },
  "services/product_photo_reader.py": { screens: ["components/owner-assistant/OwnerAssistantPanel.jsx"] },
  "services/form_filler.py": { screens: ["components/FormFillBox.jsx"] },
  "services/page_filler.py": { screens: ["components/PageFillPanel.jsx", `${CARDS}/DescriptionCard.jsx`] },
  "services/pricing_reader.py": { screens: ["components/pricing/PricingAiFill.jsx"] },
  "services/menu_reader.py": {
    screens: ["components/MenuImport.jsx", "app/[locale]/register/producer/steps/ImportOpener.jsx"],
  },
  "services/bio_generator.py": { screens: [`${CARDS}/DescriptionCard.jsx`] },
  "services/kashrut_cert_reader.py": { screens: [`${CARDS}/BadgeRequestForm.jsx`, "components/dashboard/PackagingStampField.jsx"] },
  "services/review_public_writes.py": { screens: ["components/ReviewsSection.jsx"] },
  "services/review_photos.py": { screens: ["components/ReviewsSection.jsx"] },
  "services/ai_text.py": {
    // Reply, product-description and wording suggestions: the hint under the button names it.
    hints: ["reviews.reply_suggest.hint", "settings.products.describe.hint", "dashboard.producer.writing_help.hint"],
    why: "the search fallback (llm_query_fallback) sends search words only, named on the privacy page",
  },
  "services/group_suggester.py": { why: "product and group names only, nothing about a person" },
  "services/faq_page_check.py": { why: "public text of the business, checked before it was published" },
  "services/moderation_common.py": {
    screens: ["components/EventForm.jsx", "components/ExperienceForm.jsx", "components/RecipeForm.jsx"],
  },
  "services/approved_edit_moderation.py": { why: "the business's own public text" },
  "services/producer_risk.py": { why: "the registration notice covers it and links to the privacy page" },
  "routers/health.py": { why: "a fixed one-word question that asks whether paid calls work, nothing a person wrote" },
  "services/ai_visibility_runner.py": { why: "questions built from public facts of a business, by an admin" },
};

function pyFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return e.name === "__pycache__" ? [] : pyFiles(p);
    return e.name.endsWith(".py") ? [p] : [];
  });
}
/** The code alone: a docstring or a comment that names the call is not a call. */
const codeOf = (src) => src.split('"""').filter((_, i) => i % 2 === 0).join("").split("\n").map((l) => l.split("#")[0]).join("\n");
const CALLS_MODEL = /\bmessages\.(?:create|stream|parse)\s*\(/;

const callers = pyFiles(BACKEND)
  .filter((f) => CALLS_MODEL.test(codeOf(fs.readFileSync(f, "utf8"))))
  .map((f) => path.relative(BACKEND, f).split(path.sep).join("/"))
  .sort();

describe("what a person sends to the model is said beside the box (MEH-4467)", () => {
  it("every backend file that calls the model has a row, and no row is stale", () => {
    expect(callers.length).toBeGreaterThan(10);
    expect(callers).toEqual(Object.keys(CALLERS).sort());
  });

  it("each listed screen renders the notice", () => {
    for (const { screens = [] } of Object.values(CALLERS)) {
      for (const file of screens) {
        const src = fs.readFileSync(path.join(FRONTEND, file), "utf8");
        expect(/<(?:AiNotice|CollectionNotice)\b/.test(src), file).toBe(true);
      }
    }
  });

  it("each hint and notice names Anthropic, in both languages", () => {
    for (const lang of ["he", "en"]) {
      const m = JSON.parse(fs.readFileSync(path.join(FRONTEND, "messages", `${lang}.json`), "utf8"));
      const at = (key) => key.split(".").reduce((o, k) => o[k], m);
      const kinds = ["chat", "owner_chat", "ai_fill_text", "ai_fill_both", "ai_fill_file", "ai_suggest", "ai_offer", "pricing_fill", "review", "reply", "certificate", "stamp", "experience", "event"];
      for (const key of [...CALLERS["services/ai_text.py"].hints, ...kinds.map((k) => `privacy.collection_notice.${k}`)]) {
        expect(at(key), `${lang} ${key}`).toContain("Anthropic");
      }
    }
  });
});
