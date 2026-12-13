// Refs MEH-2109 (07/12/2026): the admin card «סוכני AI באתר».
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import AdminAgentUsage from "../components/admin/AdminAgentUsage";

function renderCard(usage) {
  return render(
    <NextIntlClientProvider locale="he" messages={he}>
      <AdminAgentUsage usage={usage} />
    </NextIntlClientProvider>,
  );
}

describe("AdminAgentUsage", () => {
  it("0 calls: says no agent called, and shows no lists", () => {
    renderCard({ requests: 0, active_days: 0, clients: [], tools: [] });
    expect(screen.getByText("אף סוכן AI לא פנה לאתר ב-30 הימים האחרונים.")).toBeTruthy();
    expect(screen.queryByText("לפי סוכן")).toBeNull();
  });

  it("no usage field at all (older backend): the empty state, not a crash", () => {
    renderCard(undefined);
    expect(screen.getByText("אף סוכן AI לא פנה לאתר ב-30 הימים האחרונים.")).toBeTruthy();
  });

  it("1 call, no tool yet: the total in the singular and the no-tool line", () => {
    renderCard({ requests: 1, active_days: 1, clients: [{ name: "Claude", count: 1 }], tools: [] });
    expect(screen.getByText("פנייה אחת ביום אחד")).toBeTruthy();
    expect(screen.getByText("Claude")).toBeTruthy();
    expect(screen.getByText("עוד לא הופעל אף כלי.")).toBeTruthy();
  });

  it("many calls: the total, every assistant and every tool in the given order", () => {
    renderCard({
      requests: 12,
      active_days: 4,
      clients: [{ name: "Claude", count: 9 }, { name: "ChatGPT", count: 3 }],
      tools: [{ name: "search_businesses", count: 5 }, { name: "get_business", count: 2 }],
    });
    expect(screen.getByText("12 פניות ב-4 ימים")).toBeTruthy();
    const items = screen.getAllByRole("listitem").map((li) => li.textContent);
    expect(items).toEqual(["Claude9", "ChatGPT3", "search_businesses5", "get_business2"]);
  });
});
