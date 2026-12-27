// @ts-check
/**
 * What a visitor may choose when she reports a business, in the order shown, and
 * the message each one reads (MEH-1266). The server holds the same list
 * (backend/app/models/engagement.py REPORT_CATEGORIES).
 */
export const REPORT_CATEGORIES = Object.freeze(["food_safety", "misleading", "order", "other"]);

/** @param {string} category @returns {string} a key from the messages root */
export const reportCategoryKey = (category) =>
  category === "other" ? "reviews.report.reason_other" : `report.category_${category}`;
