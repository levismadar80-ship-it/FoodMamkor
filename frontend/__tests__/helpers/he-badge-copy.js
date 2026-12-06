/**
 * MEH-2740: tests that mock next-intl with a key-echo `useTranslations` still
 * need the real Hebrew badge copy. They mock `@/lib/use-badge-copy` with this,
 * which reads the same messages/he.json the app ships — not a second copy.
 *
 *   vi.mock("@/lib/use-badge-copy", async () =>
 *     (await import("./helpers/he-badge-copy")).badgeCopyMock);
 */
import he from "../../messages/he.json";

// MEH-4339: the same `cardLabel` rule as lib/use-badge-copy.js (a
// badges.<key>.short_label in messages → cardLabel).
export const heBadgeCopy = (badge) =>
  badge
    ? {
        ...badge,
        label: he.badges[badge.key].label,
        tooltip: he.badges[badge.key].tooltip,
        ...(he.badges[badge.key].short_label ? { cardLabel: he.badges[badge.key].short_label } : {}),
      }
    : badge;

// hasKey is the real one (it only reads `t.has`), so a mocked module keeps it.
const hasKey = (t, key) => typeof t?.has === "function" && t.has(key);
export const badgeCopyMock = { useBadgeCopy: () => heBadgeCopy, hasKey };
