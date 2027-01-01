// MEH-3218: the browser's name check says what the server's says. The cases are
// shared with tests/test_meh3218_alcohol_mark.py.
import { describe, expect, it } from "vitest";
import { cases } from "../../tests/fixtures/alcohol_name_cases.json";
import { alcoholFormFields, alcoholPayload, isAlcoholicName, isStrongName } from "@/lib/alcohol-name";

describe("alcohol-name", () => {
  it.each(cases)("«%s» → drink %s, strong %s", (name, drink, strong) => {
    expect([isAlcoholicName(name), isStrongName(name)]).toEqual([drink, strong]);
  });

  it("the owner's answer wins over the name, both ways", () => {
    expect(alcoholPayload({ name: "יין", contains_alcohol: false, alcohol_strong: true })).toEqual({ contains_alcohol: false, alcohol_strong: false });
    expect(alcoholPayload({ name: "הסוד", contains_alcohol: true })).toEqual({ contains_alcohol: true, alcohol_strong: false });
    expect(alcoholPayload({ name: "ליקר", alcohol_strong: false })).toEqual({ contains_alcohol: true, alcohol_strong: false });
  });

  it("a stored «no» on a drink's name stays «no»; a plain product can still be renamed into one", () => {
    expect(alcoholPayload({ name: "יין", ...alcoholFormFields({ name: "יין", contains_alcohol: false }) }).contains_alcohol).toBe(false);
    expect(alcoholPayload({ name: "יין", ...alcoholFormFields({ name: "סירופ", contains_alcohol: false }) }).contains_alcohol).toBe(true);
  });
});
