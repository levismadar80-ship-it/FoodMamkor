// @ts-check

/**
 * MEH-4697: signed-in home reorder placeholder hint. Only a bit is stored;
 * no order, account or session identifier. Auth transitions discard it before
 * the next identity can use the browser's early-paint placeholder.
 */
export const ORDER_AGAIN_HINT_KEY = "order_again_hint";

export function clearOrderAgainHint() {
  try {
    globalThis.localStorage.removeItem(ORDER_AGAIN_HINT_KEY);
  } catch {
    // Disabled storage cannot serve a hint.
  }
}
