/** Explicit checkout preference. One destination per signed-in account and browser.
 * Not a location cache, order draft, or address inferred from geolocation. */
type DeliveryAddress = { city: string; address: string };

const addressKey = (accountId: string) => `mehamakor:delivery-address:v1:${accountId}`;

export function normalizeDeliveryAddress(value: unknown): DeliveryAddress | null {
  if (!value || typeof value !== "object" || !("city" in value) || !("address" in value)) return null;
  if (typeof value.city !== "string" || typeof value.address !== "string") return null;
  const city = value.city.trim();
  const address = value.address.trim();
  return city && address && city.length <= 100 && address.length <= 500 ? { city, address } : null;
}

export function readSavedDeliveryAddress(accountId: string): DeliveryAddress | null {
  if (!accountId) return null;
  try {
    return normalizeDeliveryAddress(JSON.parse(globalThis.localStorage.getItem(addressKey(accountId)) ?? "null"));
  } catch {
    return null;
  }
}

export function saveDeliveryAddress(accountId: string, value: unknown): boolean {
  const cleaned = normalizeDeliveryAddress(value);
  if (!accountId || !cleaned) return false;
  try {
    globalThis.localStorage.setItem(addressKey(accountId), JSON.stringify(cleaned));
    return true;
  } catch {
    return false;
  }
}

export function forgetSavedDeliveryAddress(accountId: string): boolean {
  if (!accountId) return false;
  try {
    globalThis.localStorage.removeItem(addressKey(accountId));
    return true;
  } catch {
    return false;
  }
}
