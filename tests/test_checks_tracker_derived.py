"""MEH-4821: a new email, WhatsApp, AI tool or text page says what checks it.

The places are read from the code and the answers from docs/checks/derived.tsv.
Each case plants one mistake in the real lists and expects its one fault.
"""

import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts/ops"))

import check_tracker_derived as derived  # noqa: E402

SUM_TEST = (
    "tests/test_one_order_everywhere.py"
    "::test_the_sum_in_every_place_from_the_cart_to_the_month"
)


@pytest.fixture
def answers(monkeypatch):
    """The real answers, to spoil one of them."""
    real = derived.answers(ROOT)
    monkeypatch.setattr(derived, "answers", lambda _base: real)
    return real


def test_every_place_in_the_code_has_an_answer():
    assert (ROOT / derived.PLACES).exists()
    assert derived.faults(ROOT) == []
    for read in derived.SOURCES.values():
        assert len(read(ROOT)) > 10


@pytest.mark.parametrize("kind", derived.SOURCES)
def test_a_new_place_is_refused_until_someone_says_what_checks_it(monkeypatch, kind):
    read = derived.SOURCES[kind]
    monkeypatch.setitem(derived.SOURCES, kind, lambda base: read(base) | {"a_new_one"})
    (fault,) = derived.faults(ROOT)
    assert "a_new_one" in fault and "is new" in fault


@pytest.mark.parametrize(
    ("said", "why"),
    [
        (["tests/test_no_such_file.py::test_it"], "does not exist"),
        (["tests/test_one_order_everywhere.py::test_no_such"], "has no test"),
        (["tests/test_one_order_everywhere.py"], "has no test"),
        ([SUM_TEST], "never names"),
        (["as: welcome"], "has no test"),
        (["as: no_such_email"], "has no test"),
        (["no: "], "needs a reason"),
        (["gap: ?"], "needs a reason"),
        (["no: it names no price", "no: it names no price"], "listed twice"),
    ],
)
def test_an_answer_that_checks_nothing_is_refused(answers, said, why):
    answers[("email", "weekly_summary")] = said
    (fault,) = derived.faults(ROOT)
    assert "weekly_summary" in fault and why in fault


def test_a_place_that_left_the_code_is_refused(answers):
    answers[("email", "an_old_email")] = ["no: it names no price"]
    (fault,) = derived.faults(ROOT)
    assert "an_old_email" in fault and "not in the code" in fault


def test_a_journey_whose_test_is_gone_is_refused(monkeypatch):
    rows = derived.rows

    def spoiled(path):
        out = rows(path)
        if path.name == "journeys.tsv":
            out[0]["browser"] = "frontend/e2e/flows/gone.spec.ts"
        return out

    monkeypatch.setattr(derived, "rows", spoiled)
    (fault,) = derived.faults(ROOT)
    assert "gone.spec.ts" in fault


def test_the_report_counts_and_names_what_is_open():
    text = "\n".join(derived.report(ROOT))
    assert "מסלולים חשובים" in text.splitlines()[0]
    open_ = [p for (_, p), c in derived.answers(ROOT).items() if c[0].startswith("gap")]
    assert all(place in text for place in open_)
