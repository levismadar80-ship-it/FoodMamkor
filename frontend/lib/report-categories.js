// @ts-check
/**
 * What a visitor may choose when she reports a business, in the order shown, and
 * the message each one reads (MEH-1266). The server holds the same list
 * (backend/app/models/engagement.py REPORT_CATEGORIES).
 */
export const REPORT_CATEGORIES = Object.freeze(["food_safety", "misleading", "order", "other"]);

/** One item (a recipe, an event…) asks about its details, not about a business
 * that pretends to be another.
 * @param {string} category @param {string} [kind] what was reported; none = a business
 * @returns {string} a key from the messages root */
export const reportCategoryKey = (category, kind = "business") =>
  category === "misleading" && kind !== "business" ? "report.category_item_wrong" : `report.category_${category}`;
