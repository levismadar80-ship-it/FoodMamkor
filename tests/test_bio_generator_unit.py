"""Unit tests for app.services.bio_generator (MEH-56; MEH-1173).

Covers the structured-prompt composer and generate_bio's fail-open /
happy / truncation branches. The Anthropic call is stubbed, so no network
traffic occurs. MEH-1173 deleted the Instagram-scrape path — its handle
helpers and scrape test are gone with it.
"""

import pytest

from app.config import settings
from app.services import bio_generator as mod


class _FakeBlock:
    def __init__(self, text, type="text"):
        self.text = text
        self.type = type


class _FakeMessage:
    def __init__(self, blocks):
        self.content = blocks


class _FakeMessages:
    def __init__(self, blocks, raises=None):
        self._blocks = blocks
        self._raises = raises
        self.last_content = None

    def create(self, **kwargs):
        # Capture the composed prompt so tests can assert on line-omission.
        self.last_content = kwargs["messages"][0]["content"]
        self.last_system = kwargs.get("system")
        if self._raises:
            raise self._raises
        return _FakeMessage(self._blocks)


class _FakeClient:
    def __init__(self, blocks=None, raises=None):
        self.messages = _FakeMessages(blocks or [], raises=raises)


@pytest.fixture
def _no_key(monkeypatch):
    monkeypatch.setattr(settings, "anthropic_api_key", None, raising=False)
    monkeypatch.setattr(mod, "_client", None, raising=False)


class TestComposePrompt:
    def test_all_fields_present(self):
        p = mod._compose_prompt("ריבות", "הגליל", "מתכון סבתא")
        assert "מה העסק מוכר: ריבות" in p
        assert "אזור פעילות: הגליל" in p
        assert "מה מיוחד: מתכון סבתא" in p

    def test_business_facts_reach_the_prompt(self):
        # MEH-4235: red before — the prompt held only the owner's answers.
        facts = mod.BusinessFacts(
            name="ריבות הגליל",
            city="כרמיאל",
            categories=["ריבות ושימורים"],
            products=["ריבת תות", "ריבת משמש"],
            established_year=2015,
            tagline="ריבות בוטיק מהגליל",
        )
        p = mod._compose_prompt("ריבות", None, None, facts)
        assert "שם בית העסק: ריבות הגליל" in p
        assert "עיר הבסיס: כרמיאל" in p
        assert "קטגוריות: ריבות ושימורים" in p
        assert "מוצרים באתר: ריבת תות, ריבת משמש" in p
        assert "שנת הקמה: 2015" in p
        assert "משפט התדמית: ריבות בוטיק מהגליל" in p

    def test_empty_optional_fields_drop_their_line(self):
        p = mod._compose_prompt("ריבות", None, "   ", mod.BusinessFacts())
        assert "מה העסק מוכר: ריבות" in p
        # No dangling labels for the empty optionals.
        assert "אזור פעילות" not in p
        assert "מה מיוחד" not in p
        assert "אינסטגרם" not in p


class TestGenerateBio:
    def test_fail_open_no_client_returns_empty(self, _no_key):
        assert mod.generate_bio("מאפייה ביתית") == ""

    def test_happy_path_returns_bio(self, monkeypatch):
        monkeypatch.setattr(
            mod, "_get_client", lambda: _FakeClient([_FakeBlock("ביו נחמד")])
        )
        assert mod.generate_bio("מאפייה ביתית טרייה") == "ביו נחמד"

    def test_only_sells_reaches_prompt_when_optionals_blank(self, monkeypatch):
        fake = _FakeClient([_FakeBlock("ok")])
        monkeypatch.setattr(mod, "_get_client", lambda: fake)
        mod.generate_bio("ריבות", area=None, special="")
        assert "מה העסק מוכר: ריבות" in fake.messages.last_content
        assert "אזור פעילות" not in fake.messages.last_content

    def test_bio_without_a_sentence_end_is_cut_at_the_cap(self, monkeypatch):
        long_text = "א" * 600
        monkeypatch.setattr(
            mod, "_get_client", lambda: _FakeClient([_FakeBlock(long_text)])
        )
        assert len(mod.generate_bio("מאפייה")) == mod.BIO_MAX_CHARS

    def test_long_bio_is_cut_at_the_last_whole_sentence(self, monkeypatch):
        # MEH-4229: 300 + "." + 200 → the 400-char cut ends after the dot.
        long_text = "א" * 300 + "." + "ב" * 200
        monkeypatch.setattr(
            mod, "_get_client", lambda: _FakeClient([_FakeBlock(long_text)])
        )
        assert mod.generate_bio("מאפייה") == "א" * 300 + "."

    def test_bio_of_300_chars_is_kept_whole(self, monkeypatch):
        # Red under the old 150-char cut.
        text = "ג" * 300
        monkeypatch.setattr(mod, "_get_client", lambda: _FakeClient([_FakeBlock(text)]))
        assert mod.generate_bio("מאפייה") == text

    def test_blank_sells_returns_empty(self, monkeypatch):
        # client present but sells strips to empty → early return ""
        monkeypatch.setattr(mod, "_get_client", lambda: _FakeClient([_FakeBlock("x")]))
        assert mod.generate_bio("   ") == ""

    def test_system_prompt_carries_the_claim_rules(self, monkeypatch):
        # Reads the prompt text on purpose (MEH-3531): no model runs in CI, so
        # the rules sent are the only behaviour there is to check.
        fake = _FakeClient([_FakeBlock("ok")])
        monkeypatch.setattr(mod, "_get_client", lambda: fake)
        mod.generate_bio("ריבות")
        assert "כשרות" in fake.messages.last_system
        assert "אורגני" in fake.messages.last_system
        assert "רק בעובדות שבהודעה" in fake.messages.last_system

    @pytest.mark.parametrize(
        "claim",
        ["הכל כשר למהדרין.", "בהשגחת הרבנות.", "הירקות אורגניים.", "Kosher too."],
    )
    def test_a_claim_sentence_is_dropped(self, monkeypatch, claim):
        # MEH-4235: red before — the model's text went out as written.
        text = f"אנחנו אופים לחם בכרמיאל. {claim} בואו לבחור מהמוצרים."
        monkeypatch.setattr(mod, "_get_client", lambda: _FakeClient([_FakeBlock(text)]))
        assert (
            mod.generate_bio("לחם") == "אנחנו אופים לחם בכרמיאל. בואו לבחור מהמוצרים."
        )

    @pytest.mark.parametrize("claim", ['בד"ץ העדה.', "באישור הרבנות.", "גלאט למהדרין."])
    def test_kashrut_wording_without_the_word_kosher_is_dropped(
        self, monkeypatch, claim
    ):
        text = f"אנחנו מעשנים בשר. {claim}"
        monkeypatch.setattr(mod, "_get_client", lambda: _FakeClient([_FakeBlock(text)]))
        assert mod.generate_bio("בשר") == "אנחנו מעשנים בשר."

    @pytest.mark.parametrize(
        "text",
        [
            "מאפיית \"הכשרון\" בכרמיאל. לחם.",
            "שפים מוכשרים מכינים לנו את הבצק.",
            'חבילות של 2.5 ק"ג.\nבאתר shop.co.il שלנו... ועוד.',
        ],
    )
    def test_text_without_a_claim_is_returned_untouched(self, monkeypatch, text):
        # Review of MEH-4235: the first splitter cut «2.5» to «2.» and
        # «shop.co.il» to «shop. co.», and «כשרון» counted as a claim.
        monkeypatch.setattr(mod, "_get_client", lambda: _FakeClient([_FakeBlock(text)]))
        assert mod.generate_bio("לחם") == text

    def test_decimal_survives_next_to_a_dropped_sentence(self, monkeypatch):
        text = 'חבילות של 2.5 ק"ג. הכל כשר. טעים.'
        monkeypatch.setattr(mod, "_get_client", lambda: _FakeClient([_FakeBlock(text)]))
        assert mod.generate_bio("לחם") == 'חבילות של 2.5 ק"ג. טעים.'

    def test_only_claims_gives_empty(self, monkeypatch):
        monkeypatch.setattr(
            mod, "_get_client", lambda: _FakeClient([_FakeBlock("הכל כשר.")])
        )
        assert mod.generate_bio("לחם") == ""

    def test_client_raises_returns_empty(self, monkeypatch):
        monkeypatch.setattr(
            mod, "_get_client", lambda: _FakeClient(raises=RuntimeError("down"))
        )
        assert mod.generate_bio("מאפייה ביתית") == ""
