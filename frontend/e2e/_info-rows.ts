import { expect, type Page } from "@playwright/test";

/**
 * Module:   _info-rows
 * Purpose:  Open the business page's closed rows (delivery, pickup, hours,
 *           getting there) before a spec reads what is inside them. On a phone
 *           a row is closed until a tap (MEH-4467); from lg, and on a business
 *           with one such fact, the details are open and there is no toggle, so
 *           these helpers do nothing there.
 *           The contact row is the same kind of thing at every width: past
 *           four channels the rest wait behind «עוד» (openAllContactChannels).
 * Related:  app/[locale]/producer/[id]/components/BusinessInfo.jsx,
 *           app/[locale]/producer/[id]/components/ContactCard.jsx
 */
const TOGGLES = '[data-testid^="info-"][data-testid$="-toggle"]';

async function open(page: Page, testid: string): Promise<void> {
  const toggle = page.getByTestId(testid).filter({ visible: true });
  // A tap before the page hydrated does nothing, so tap until it reads open.
  await expect(async () => {
    if ((await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "true", { timeout: 1_000 });
  }).toPass({ timeout: 20_000 });
}

export async function openInfoRow(page: Page, key: "delivery" | "pickup" | "hours" | "location"): Promise<void> {
  await expect(page.getByTestId(`info-${key}`).filter({ visible: true })).toHaveCount(1, { timeout: 20_000 });
  const id = `info-${key}-toggle`;
  if (await page.getByTestId(id).filter({ visible: true }).count()) await open(page, id);
}

export async function openAllInfoRows(page: Page): Promise<void> {
  const ids = await page
    .locator(TOGGLES)
    .filter({ visible: true })
    .evaluateAll((els) => els.map((el) => el.getAttribute("data-testid")!));
  for (const id of ids) await open(page, id);
}

/** The channels behind «עוד». Which ones wait there differs by width: the
 *  phone's row starts with WhatsApp, which on desktop is the button beside it. */
export async function openAllContactChannels(page: Page): Promise<void> {
  const id = "contact-channels-more";
  if (await page.getByTestId(id).filter({ visible: true }).count()) await open(page, id);
}
