"""The money scenarios (MEH-3180): what can go wrong with a charge, and the test that holds it.

The owner does not read code, so «was a declined card thought of?» is answered
here and not by her. Each scenario names the test that goes red when it breaks,
or None: not built. While one is None, charging stays off. The reviewer's side
of the same list is .claude/commands/adversarial-review-money.md.

This is a checklist that holds a switch, not a proof: it sees that a test exists,
and the money reviewer reads that the test runs the scenario it stands for.

Building one: write its test and replace None. The sandbox line takes the path of
the written record of the run (docs/…) instead of a test. When no None is left,
remove BLOCKER from pricing.SWITCH_ON_BLOCKERS.
"""

import re
from pathlib import Path

from app import pricing

TESTS = Path(__file__).resolve().parent
APP = TESTS.parent / "backend" / "app"
BLOCKER = "charge-scenarios-tested-and-run-in-sandbox"

# What the site already does: counts orders, sums a month, logs payments.
COUNTING = {
    "the same sign-up counted twice": "test_meh3179_billing_ledger.py::test_recording_one_signup_twice_writes_one_row",
    "the monthly job runs twice": "test_meh3180_monthly_summary.py::test_running_again_sends_nothing_more",
    "cancelled before the summary": "test_meh3180_monthly_summary.py::test_a_booking_cancelled_before_the_summary_is_not_in_it",
    "cancelled after the summary, before the charge": "test_meh3180_monthly_summary.py::test_a_booking_cancelled_after_the_summary_is_not_charged",
    "one cancellation taken off twice": "test_meh3180_monthly_summary.py::test_a_reported_booking_is_not_taken_off_twice_at_the_close",
    "the sum grows after the business was told": "test_meh3180_monthly_summary.py::test_closing_never_raises_what_the_business_was_told",
    "the business never approved the terms": "test_meh3180_billing_notice.py::test_no_answer_by_the_last_day_is_not_charged",
    "two subscriptions at once": "test_meh3180_monthly_statement.py::test_an_account_that_would_pay_twice_is_refused",
    "a test business": "test_meh3180_monthly_summary.py::test_a_test_business_never_gets_a_summary",
    "half an agora in a fee": "test_meh3179_pricing_mirror.py::test_rounding_is_half_up_to_a_whole_agora",
    "a yearly refund larger than what was paid": "test_meh3295_properties.py::test_a_yearly_refund_is_the_whole_months_left",
    "marked paid with only a deposit": "test_order_payments.py::test_a_deposit_then_the_balance_marks_it_paid",
    "a payment on another business's order": "test_order_payments.py::test_another_business_gets_a_404",
}

SANDBOX = "the whole path was run in the provider's sandbox"
# What code that takes money through a payment provider owes. None exists yet.
CHARGING: dict[str, str | None] = {
    "switch off: no call reaches the provider (its client mocked)": None,
    "declined card: not marked paid, the person is told, retries end": None,
    "expired or replaced card on a repeating charge": None,
    "no answer from the provider: ask it before charging again": None,
    "button pressed twice or job run twice: one charge": None,
    "webhook with a wrong or missing signature is refused": None,
    "the same webhook twice changes nothing": None,
    "webhooks out of order do not move a paid row back": None,
    "amount or currency differs from our row: not marked paid": None,
    "the return page alone never marks a payment as paid": None,
    "cancelled before the charge: nothing is taken": None,
    "full refund, once": None,
    "partial refund, never above what was paid": None,
    "the provider refuses a refund: the admin hears": None,
    "chargeback: recorded, and the admin hears": None,
    "charged but our save failed: found and repaired, not charged again": None,
    "one receipt for each payment, none for a failed one": None,
    # Tax Authority circular 24/2004, 2.5.3: an emailed receipt with a secured
    # signature covers a card, a crossed cheque or a bank transfer only.
    "no emailed receipt on a Bit payment while BIT_BY_LINK is off": None,
    # The same circular, 2.5.4: billing_receipts keeps a link only.
    "the signed receipt file itself is kept, not only its link": None,
    "test keys never run on the live site": None,
    "no card details in tables, logs or emails": None,
    "daily comparison with the provider's list": None,
    SANDBOX: None,
}

# File that talks to a payment provider (path under backend/app) → the switch in
# app/pricing.py that keeps it from charging while a scenario is still None. Its
# name says money (NAMED), so scripts/checks/pr-evidence-guard.sh asks for the
# money review on every change to it.
PROVIDER_FILES: dict[str, str] = {}
OFF = (False, "launch")
NAMED = re.compile(r"billing|payment|refund|receipt|charge|checkout")

_PROVIDERS = re.compile(
    r"payme(?!n|t)|meshulam|greeninvoice|cardcom|tranzila|pelecard|payplus|yaadpay"
    r"|zcredit|\bicount\b|\bsumit\b|stripe|paypal|braintree|adyen|rapyd|takbull"
    r"|allpay|icredit|yaad\.net|\bhyp\.co|morning\.co|\bgrow\.(link|business|website)",
    re.IGNORECASE,
)
# It checks the address of a link the business pastes; nothing is charged.
_NOT_CHARGING = {"schemas/payment_link.py"}


def provider_files(root: Path = APP) -> set[str]:
    found = {
        p.relative_to(root).as_posix()
        for p in root.rglob("*.py")
        if _PROVIDERS.search(p.read_text(encoding="utf-8"))
    }
    return found - _NOT_CHARGING


def switched_on_too_early(
    scenarios: dict[str, str | None], files: dict[str, str]
) -> list[str]:
    """Files whose switch is on while a scenario has no test."""
    if all(scenarios.values()):
        return []
    return sorted(
        f for f, switch in files.items() if getattr(pricing, switch) not in OFF
    )


def test_every_named_test_exists():
    named = [t for t in (*COUNTING.values(), *CHARGING.values()) if t]
    for ident in named:
        file_name, _, test_name = ident.partition("::")
        if ident == CHARGING[SANDBOX]:  # not a test: the written record of the run
            assert ident.startswith("docs/"), ident
            assert (TESTS.parent / ident).is_file(), ident
            continue
        path = TESTS / file_name
        assert path.is_file(), ident
        assert re.search(
            rf"^\s*(async )?def {test_name}\(",
            path.read_text(encoding="utf-8"),
            re.MULTILINE,
        ), ident


def test_the_list_only_grows_and_no_test_stands_for_two_scenarios():
    """Emptying the list, or pointing every line at one test, would open charging."""
    assert len(CHARGING) >= 23
    built = [t for t in CHARGING.values() if t]
    assert len(built) == len(set(built))


def test_charging_stays_blocked_while_a_scenario_has_no_test():
    not_built = [name for name, test in CHARGING.items() if test is None]
    assert (BLOCKER in pricing.SWITCH_ON_BLOCKERS) == bool(not_built), not_built


def test_code_that_talks_to_a_payment_provider_is_listed_here():
    """Fails on the first PR that adds one: list the file in PROVIDER_FILES with
    its switch, and give the scenarios it handles their tests in the same PR."""
    assert provider_files() == set(PROVIDER_FILES)
    assert [f for f in PROVIDER_FILES if not NAMED.search(Path(f).name)] == []
    # A switch the file never reads would hold nothing.
    for file_name, switch in PROVIDER_FILES.items():
        assert switch in (APP / file_name).read_text(encoding="utf-8"), file_name


def test_a_provider_file_is_switched_off_while_a_scenario_has_no_test():
    assert switched_on_too_early(CHARGING, PROVIDER_FILES) == []


def test_the_two_checks_above_can_fail(tmp_path, monkeypatch):
    (tmp_path / "pay.py").write_text('URL = "https://live.payme.io/api"\n')
    (tmp_path / "ok.py").write_text("payment_method = PayMethod.cash\n")
    assert provider_files(tmp_path) == {"pay.py"}
    monkeypatch.setattr(pricing, "BILLING_PHASE", "billing")
    files = {"pay.py": "BILLING_PHASE"}
    assert switched_on_too_early({"declined": None}, files) == ["pay.py"]
    assert switched_on_too_early({"declined": "a.py::b"}, files) == []
