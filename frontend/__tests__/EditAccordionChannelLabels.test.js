// MEH-4564: the «קשר» card on /producer/dashboard/edit shows the primary
// channel as tAcc(`channel_${method}`). A method added to CONTACT_METHODS
// without that key rendered the raw key path. Config shape: nothing renders
// the full method list, so this reads the message files (one comment, rule MEH-3531).
import he from "../messages/he.json";
import en from "../messages/en.json";
import constants from "../lib/server-constants.json";
import { describe, it, expect } from "vitest";

describe("edit accordion channel labels", () => {
  it.each(constants.contact_methods)("has a label for %s in he and en", (method) => {
    expect(he.dashboard.producer.edit_accordion[`channel_${method}`]).toBeTruthy();
    expect(en.dashboard.producer.edit_accordion[`channel_${method}`]).toBeTruthy();
  });
});
