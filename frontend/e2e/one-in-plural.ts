/**
 * Module:   one-in-plural
 * Purpose:  «1 הזמנות»: finds a count of one with a plural noun after it, for
 *           the two checks that open a list with one row
 *           (flows/103-lists-none-one-many.spec.ts and
 *           __tests__/ServerListsNoneOneMany.test.jsx).
 * Does NOT: see a count that is not next to its noun, or an English one.
 */
export const ONE_IN_PLURAL = /(?:^|[^\d.,:/])1 (?:[א-ת]+(?:ים|ות)|בתי [א-ת]+)(?![א-ת])/g;
