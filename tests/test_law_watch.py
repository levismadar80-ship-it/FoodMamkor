"""scripts/ops/law_watch.py: a new amendment is news, and a page it could not
read is never «nothing»."""

import importlib.util
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("law_watch", ROOT / "scripts/ops/law_watch.py")
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)

_BOX = "{{ח:תיבה|%s|%s|https://fs.knesset.gov.il/%s.pdf}}"


def _page(*boxes):
    listed = "; ".join(_BOX % box for box in boxes)
    # A link in the law's own text, after the header, is not an amendment.
    body = _BOX % ("9", "נוסח קודם", "9/old_text")
    return "{{ח:פתיח-התחלה}}\n" + listed + "\n{{ח:סוגר}}\n" + body


def test_only_an_amendment_not_seen_before_is_news():
    page = _page(("תשמ״א, 128", "חוק", "9/law_1"), ("תשפ״ז, 8", "תיקון מס׳ 20", "26/law_2"))
    seen = {"חוק א": ["law_1"], "חוק ב": ["law_1", "law_2"]}

    news, unread = mod.check(seen, lambda _: page, 0)

    assert unread == {}
    assert news == {
        "חוק א": {"law_2": "תיקון מס׳ 20 (תשפ״ז, 8) https://fs.knesset.gov.il/26/law_2.pdf"}
    }


def test_an_amendment_with_no_link_is_news_too():
    page = _page(("תשמ״א, 128", "חוק", "9/law_1")).replace(
        "\n{{ח:סוגר}}", "; {{ח:תיבה|תשפ״ז, 9|הודעה}}\n{{ח:סוגר}}"
    )

    news, _ = mod.check({"חוק א": ["law_1"]}, lambda _: page, 0)

    assert news == {"חוק א": {"תשפ״ז,_9_הודעה": "הודעה (תשפ״ז, 9)"}}


def test_a_page_that_moved_or_failed_is_reported_as_not_checked():
    def read(law):
        if law == "נכשל":
            raise OSError("HTTP 429")
        return "<html>הדף לא קיים</html>"

    news, unread = mod.check({"נכשל": ["a"], "נעלם": ["a"]}, read, 0)

    assert news == {}
    assert unread == {"נכשל": "HTTP 429", "נעלם": "the page has no list of amendments"}


def test_the_result_of_a_run_and_accepting_it(tmp_path, monkeypatch):
    seen = tmp_path / "seen.tsv"
    seen.write_text("# header\nחוק א\tlaw_1\n", encoding="utf-8")
    pages = [_page(("1", "חוק", "law_1"), ("2", "תיקון", "law_2"))]
    real = mod.check
    monkeypatch.setattr(mod, "SEEN", seen)
    monkeypatch.setattr(mod, "check", lambda laws: real(laws, lambda _: pages[-1], 0))

    assert mod.main([]) == 1
    assert mod.main(["--accept"]) == 1
    assert seen.read_text(encoding="utf-8") == "# header\nחוק א\tlaw_1 law_2\n"
    assert mod.main([]) == 0
    pages.append("nothing here")
    assert mod.main([]) == 2


def test_the_real_list_can_be_read():
    seen = mod.read_seen(mod.SEEN)
    assert "חוק הגנת הצרכן" in seen
    assert all(ids for ids in seen.values())
