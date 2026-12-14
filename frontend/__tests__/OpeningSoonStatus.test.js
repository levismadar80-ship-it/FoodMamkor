/**
 * MEH-4571 — «נפתח בקרוב». A business whose opening_date is after today
 * (Israel calendar) shows «נפתח ב־{date}» instead of its order-hours line;
 * vacation still wins; the opening day itself is open.
 */
import { describe, it, expect } from "vitest";
import { isOpeningSoon } from "@/lib/availability";
import { ProducersFeedSchema, ProducerDetailSchema } from "@/lib/schemas";
import { contractRow } from "./helpers/contract-row";
import { orderStatusLabel, resolveHeaderStatus } from "@/app/[locale]/producer/[id]/lib/order-status";

const OPEN = { state: "open", nextChange: new Date("2027-01-12T15:00:00Z") };
const t = (key, values) => (values ? `${key}|${JSON.stringify(values)}` : key);

describe("isOpeningSoon", () => {
  it("is true only while the opening date is after today", () => {
    expect(isOpeningSoon({ opening_date: "2027-01-13" }, "2027-01-12")).toBe(true);
    expect(isOpeningSoon({ opening_date: "2027-01-12" }, "2027-01-12")).toBe(false);
    expect(isOpeningSoon({ opening_date: "2027-01-01" }, "2027-01-12")).toBe(false);
    expect(isOpeningSoon({ opening_date: null }, "2027-01-12")).toBe(false);
    expect(isOpeningSoon({}, "2027-01-12")).toBe(false);
  });
});

describe("resolveHeaderStatus — opening_soon", () => {
  it("wins over an open order window", () => {
    const s = resolveHeaderStatus({ isVacation: false, openingDate: "13 בינואר", orderStatus: OPEN });
    expect(s.branch).toBe("opening_soon");
    expect(s.testid).toBe("status-opening-soon");
    expect(orderStatusLabel(s, t)).toBe('producer.detail.header.status.opening_soon|{"date":"13 בינואר"}');
  });

  it("vacation still wins over opening soon", () => {
    const s = resolveHeaderStatus({ isVacation: true, openingDate: "13 בינואר", orderStatus: OPEN });
    expect(s.branch).toBe("vacation");
  });

  it("without an opening date the order window decides, as before", () => {
    const s = resolveHeaderStatus({ isVacation: false, openingDate: null, orderStatus: OPEN });
    expect(s.branch).toBe("orders_open");
  });

  it("opening soon with no order window still shows a line", () => {
    const s = resolveHeaderStatus({ isVacation: false, openingDate: "13 בינואר", orderStatus: null });
    expect(s?.branch).toBe("opening_soon");
  });
});

describe("the producers feed keeps opening_date", () => {
  // z.object strips an undeclared key: without the declaration the card
  // would never see the date the API sends.
  it("a parsed feed row still carries opening_date", () => {
    const row = contractRow(ProducerDetailSchema, { opening_date: "2027-01-13" });
    const [parsed] = ProducersFeedSchema.parse([row]);
    expect(parsed.opening_date).toBe("2027-01-13");
  });
});
