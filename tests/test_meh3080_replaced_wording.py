"""A new wording must reach every place (scripts/checks/replaced_wording.py)."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts" / "checks"))
from replaced_wording import CONCEPTS, left, rows, said_otherwise  # noqa: E402

MENU = "הופעה ב-Gemini וב-Claude"


def test_a_list_of_names_that_became_one_word_is_found_elsewhere():
    before = {"mcp.title": "מחברים את Claude ואת Gemini למהמקור", "nav.ai": MENU}
    after = {**before, "mcp.title": "מחברים עוזרי AI למהמקור"}
    assert left(before, after) == {"Claude + Gemini": ["nav.ai"]}


def test_a_changed_word_is_found_in_the_other_sentences():
    before = {"a": "נכין לכם עמוד העסק עכשיו", "b": "פתחו את עמוד העסק שלכם", "c": "עמוד הבית"}
    after = {**before, "a": "נכין לכם חנות אונליין עכשיו"}
    assert left(before, after) == {"עמוד העסק": ["b"]}


def test_quiet_when_every_place_changed_or_only_words_were_added():
    before = {"a": "שלחו עכשיו הודעה", "b": "שלחו עכשיו תמונה"}
    assert left(before, {"a": "כתבו היום הודעה", "b": "כתבו היום תמונה"}) == {}
    assert left(before, {**before, "a": "שלחו עכשיו הודעה לבית העסק"}) == {}


def test_a_sentence_written_anew_is_not_an_edit():
    before = {"a": "שלחו עכשיו הודעה", "b": "שלחו עכשיו תמונה"}
    assert left(before, {**before, "a": "אין כאן עדיין מתכונים להצגה באזור"}) == {}


ROOT = Path(__file__).resolve().parents[1]
BAG = "bag\tסל הפתעה\tסלי? הפתעה\tסלי? הצלה|שקית הפתעה\t-"
TEXTS = {"a": "כאן מחפשים סל הצלה לסוף היום", "b": "לקנות שקית הפתעה", "c": "איך קונים סל הפתעה", "d": "סל לחם"}


def test_a_text_that_took_the_chosen_name_lists_the_other_names():
    after = {**TEXTS, "a": "כאן מחפשים סל הפתעה לסוף היום"}
    assert said_otherwise(TEXTS, after, rows(BAG)) == {"bag": ["b"]}


def test_a_new_name_lists_every_text_in_any_name():
    after = {**TEXTS, "a": "כאן מחפשים חבילה טובה לסוף היום"}
    assert said_otherwise(TEXTS, after, rows(BAG)) == {"bag": ["b", "c"]}


def test_a_changed_row_lists_who_still_says_the_old_name():
    new = "bag\tחבילה\tחבילה\tסלי? (הצלה|הפתעה)|שקית הפתעה\t-"
    assert said_otherwise(TEXTS, TEXTS, rows(new), rows(BAG)) == {"bag": ["a", "b", "c"]}


def test_quiet_when_the_name_stayed():
    after = {**TEXTS, "c": "איך מזמינים סל הפתעה", "d": "סל לחם טרי"}
    assert said_otherwise(TEXTS, after, rows(BAG)) == {}


def test_every_row_knows_its_own_name_and_a_check_that_exists():
    text = (ROOT / CONCEPTS).read_text(encoding="utf-8")
    lines = [line.split("\t") for line in text.splitlines() if line and not line.startswith("#")]
    assert len({r[0] for r in lines}) == len(lines) >= 20
    for name, chosen, own, others, held in lines:
        _, chosen_re, others_re = rows("\t".join([name, chosen, own, others]))[name]
        assert chosen_re.search(chosen), name
        assert not others_re.search(chosen_re.sub("", chosen)), name
        assert held == "-" or (ROOT / held).exists(), name
