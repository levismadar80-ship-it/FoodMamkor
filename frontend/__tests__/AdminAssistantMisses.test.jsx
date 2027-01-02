// MEH-4821: /admin/analytics lists the topics the site assistant could not
// answer. States: 0 / 1 / many rows, and every topic the server may send has words.
import fs from "node:fs";
import path from "node:path";
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import en from "../messages/en.json";
import AdminAssistantMisses from "@/components/admin/AdminAssistantMisses";

const copy = he.admin.analytics;
const mount = (rows) =>
  render(
    <NextIntlClientProvider locale="he" messages={he}>
      <AdminAssistantMisses rows={rows} />
    </NextIntlClientProvider>,
  );

describe("AdminAssistantMisses", () => {
  it("no rows: the empty line, no list", () => {
    mount([]);
    expect(screen.getByText(copy.assistant_misses_empty)).toBeInTheDocument();
    expect(screen.queryByRole("list")).toBeNull();
  });

  it("one topic asked once", () => {
    mount([{ topic: "account", asked: 1 }]);
    expect(screen.getByRole("listitem")).toHaveTextContent(`${copy.assistant_topics.account}פעם אחת`);
    expect(screen.queryByText(copy.assistant_misses_empty)).toBeNull();
  });

  it("many topics keep the server's order", () => {
    mount([{ topic: "delivery", asked: 3 }, { topic: "other", asked: 2 }]);
    expect(screen.getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      `${copy.assistant_topics.delivery}3 פעמים`,
      `${copy.assistant_topics.other}פעמיים`,
    ]);
  });

  it("has words for exactly the topics the server counts, in both languages", () => {
    const source = fs.readFileSync(
      path.join(__dirname, "../../backend/app/services/unanswered_topics.py"), "utf8");
    const list = source.match(/^SITE_TOPICS[^{]*\{([\s\S]*?)^\}/m)?.[1] ?? "";
    const keys = [...list.matchAll(/^ {4}"([a-z_]+)":/gm)].map((m) => m[1]).sort();
    expect(keys.length).toBeGreaterThan(5);
    expect(Object.keys(copy.assistant_topics).sort()).toEqual(keys);
    expect(Object.keys(en.admin.analytics.assistant_topics).sort()).toEqual(keys);
  });
});
