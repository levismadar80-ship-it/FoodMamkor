// Match only offers already loaded for the active city, day and status.
const normalize = (text) => text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

export function offersMatching(rows, query, fields) {
  const words = normalize(query).split(" ").filter(Boolean);
  if (!words.length) return rows;
  return rows.filter((row) => {
    const haystack = normalize(fields(row).flat().filter((field) => typeof field === "string").join(" "));
    return words.every((word) => haystack.includes(word));
  });
}

export const groupBuySearchFields = (row) => [row.title, row.product_name, row.producer_name, row.city, row.description, row.pickup_location?.city];
export const rescueSearchFields = (row) => [row.item_name, row.typical_items, row.producer?.name, row.producer?.location_city, row.producer?.city];
