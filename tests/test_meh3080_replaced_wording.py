"""A new wording must reach every place (scripts/checks/replaced_wording.py)."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts" / "checks"))
from replaced_wording import left  # noqa: E402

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
