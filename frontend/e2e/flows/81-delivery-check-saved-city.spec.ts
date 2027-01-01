/**
 * Spec:     81-delivery-check-saved-city
 * Purpose:  On a business page, the city of an earlier visit answers «מגיעים
 *           אלייך?» in one tap (MEH-3080): offered, not checked by itself, and
 *           nothing below it moves when it appears or leaves.
 * Does NOT: re-test the answers themselves (26-delivery-checker.spec.ts and
 *           __tests__/DeliveryChecker.test.jsx).
 */
import type { Page } from "@playwright/test";
import { openInfoRow } from "../_info-rows";
import { expect, test } from "./_cloudinary-stub";
import { layoutSettled } from "./_layout-settled";
import { settledField } from "./_settled-field";
import { stableCatalog } from "./_stable-catalog";
import { readList } from "./_list-read";
import { isDeliveryCheckerOnPage } from "@/lib/delivery-coverage";

type Producer = {
  id: string;
  offers_delivery?: boolean;
  delivery_nationwide?: boolean;
  delivery_areas?: { city?: string }[];
};

// GET /producers is 120 a minute per IP, a page here spends several, and CI
// repeats a changed spec 10 times. At 3 repeats one local run in seven got 429.
const LIST_REPEATS = 2;

async function servedBusiness(page: Page) {
  const res = await readList(page.request, "/api/producers");
  expect(res.ok(), "GET /producers must respond 2xx").toBeTruthy();
  const rows = stableCatalog((await res.json()) as Producer[]);
  const found = rows.find(
    // Sapir 31/12: the checker is on the page only from seven towns.
    (row) =>
      !row.delivery_nationwide &&
      isDeliveryCheckerOnPage({ offersDelivery: row.offers_delivery, nationwide: false, areas: row.delivery_areas }),
  );
  expect(found, "the seeded catalogue has a business that delivers to named cities").toBeTruthy();
  return { id: found!.id, city: found!.delivery_areas!.find((area) => area.city)!.city! };
}

for (const viewport of [{ width: 390, height: 844 }, { width: 1280, height: 900 }]) {
  test(`${viewport.width}: the saved city answers in one tap and moves nothing`, async ({ page }, testInfo) => {
    // eslint-disable-next-line playwright/no-skipped-test -- gated on the run's repeat index, not on the page
    test.skip(testInfo.repeatEachIndex >= LIST_REPEATS, "the list has a per-minute limit");
    await page.setViewportSize(viewport);
    const business = await servedBusiness(page);

    await page.addInitScript((city) => localStorage.setItem("user_city", city), business.city);
    await page.goto(`/producer/${business.id}`);
    await openInfoRow(page, "delivery");
    const checker = await settledField(page, "delivery-checker");
    const offer = checker.getByTestId("delivery-checker-saved-city");
    await expect(checker.getByTestId("delivery-checker-locate")).toBeVisible();
    await expect(offer).toHaveText(`${business.city}?`);
    await expect(checker.getByRole("combobox")).toHaveValue("");
    await expect(checker.getByTestId("delivery-checker-result")).toHaveAttribute("data-result", "none");

    // The same box without the offer: the row's height is held either way.
    // Emptied in place, not on a second load (the list limit above).
    const heightWith = (await checker.boundingBox())!.height;
    const save = (city: string) =>
      page.evaluate((value) => {
        localStorage.setItem("user_city", value);
        window.dispatchEvent(new CustomEvent("mehamakor:city-changed"));
      }, city);
    await save("");
    await expect(offer).toHaveCount(0);
    expect((await checker.boundingBox())!.height).toBe(heightWith);

    // The longest city name on the narrowest phone stays inside the box.
    await page.setViewportSize({ width: 320, height: 700 });
    await openInfoRow(page, "delivery");
    await save("מודיעין-מכבים-רעות");
    const [box, button] = [await checker.boundingBox(), await offer.boundingBox()];
    expect(button!.x).toBeGreaterThanOrEqual(box!.x);
    await page.setViewportSize(viewport);
    await save(business.city);

    // The worst place for the tap: the offer at the bottom of what the page's
    // own fixed controls leave free, so the answer opens underneath them.
    // The two changes of width above must have ended first.
    await layoutSettled(offer);
    await offer.evaluate((el) => {
      const free = innerHeight - parseFloat(getComputedStyle(document.documentElement).scrollPaddingBottom);
      scrollBy({ top: el.getBoundingClientRect().bottom - free, behavior: "instant" });
    });
    await offer.click();
    const answer = checker.getByTestId("delivery-checker-result");
    await expect(answer).toHaveAttribute("data-result", "yes");
    // What covers it is named, with the numbers: on 29/12 this was false for 20
    // seconds, once, and the log said no more than that (MEH-4467).
    await expect
      .poll(() => answer.evaluate((el) => {
        const { left, width, top, bottom } = el.getBoundingClientRect();
        const over = document.elementFromPoint(left + width / 2, bottom - 2);
        if (el.contains(over)) return "in view";
        const padding = getComputedStyle(document.documentElement).scrollPaddingBottom;
        return `top ${top}, bottom ${bottom} of ${innerHeight}, padding ${padding}, under ${over?.outerHTML.slice(0, 160)}`;
      }), { message: "the whole answer is in view, not under a fixed bar" })
      .toBe("in view");
    await expect(checker.getByRole("combobox")).toHaveValue(business.city);
    await expect(offer).toHaveCount(0);
  });
}
