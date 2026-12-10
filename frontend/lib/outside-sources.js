// @ts-check
/**
 * MEH-4459 (Sapir 9/12/2026): pages that state an outside fact (a study, a
 * law, a tax figure, a government registry) link to where it comes from, so
 * anyone can check it. A claim about what WE do gets a «?» instead, never an
 * article. The link labels are approved copy in messages/*.json.
 */

// Spiegel Research Center (Northwestern): 5 reviews → 270% more likely to buy.
export const REVIEWS_STUDY_URL = "https://spiegel.medill.northwestern.edu/How-Online-Reviews-Influence-Sales";

// Kol Zchut: the exempt dealer (עוסק פטור) and this year's turnover ceiling.
export const EXEMPT_DEALER_URL = "https://www.kolzchut.org.il/he/%D7%A2%D7%95%D7%A1%D7%A7_%D7%A4%D7%98%D7%95%D7%A8";

// Kol Zchut: what the Consumer Protection Law asks of a business selling remotely.
export const REMOTE_SALE_LAW_URL =
  "https://www.kolzchut.org.il/he/%D7%A2%D7%A1%D7%A7%D7%AA_%D7%9E%D7%9B%D7%A8_%D7%9E%D7%A8%D7%97%D7%95%D7%A7";

// gov.il: the Ministry of Health service for a food production license.
export const FOOD_LICENSE_SERVICE_URL = "https://www.gov.il/he/service/license-food-production";

export { KASHRUT_BUSINESS_PORTAL_URL } from "@/lib/official-registries";
