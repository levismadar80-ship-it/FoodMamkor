// Self-test of gallery-site.mjs. Run: node --test scripts/qa/gallery-site.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { placeEarlier } from "./gallery-site.mjs";

test("an earlier picture sits beside the new one of the same screen, whatever its title was", () => {
  const now = ["1 אורחים/390 טלפון/טוב שנשאר (·rescue).png", "1 אורחים/1280 מחשב/טוב שנשאר (·rescue).png", "4 מצבי בית העסק/390 טלפון/נדחה.png"];
  const earlier = ["1 אורחים/390 טלפון/סלי הפתעה (·rescue).png", "1 אורחים/390 טלפון/עמוד שנמחק (·old).png", "4 מצבי בית העסק/390 טלפון/נדחה.png"];
  assert.deepEqual(placeEarlier(earlier, now).map(([, to]) => to), [now[0], earlier[1], now[2]]);
});
