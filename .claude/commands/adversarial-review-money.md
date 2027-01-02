Run adversarial review specialized for money: what is charged, returned,
counted, shown as a price, or marked as paid.

Use this variant when the diff touches a file `is_money_file` in
`scripts/checks/pr-evidence-guard.sh` names, or any other code that talks to a
payment provider or changes how much someone pays. That guard asks for the
answer in the PR body (`Money review:`).

The owner does not read code or test lists. This review is the reading, so
nothing here ends in "the owner should check". What goes to her is only a
choice about who pays, how much, or when, in plain Hebrew.

Read the tests too, and run the ones you cite. For each line below that fits the
diff write: what the code does, `file:line`, and the test that goes red when it
breaks. No such test is a finding. "Not checked" is an answer, a guess is not.

## Every money change

1. **Counted once.** The same booking, job, button press or retry arrives twice,
   also at the same moment. What makes the second one a no-op: a unique
   constraint or a lock, not an `if` before the insert.
2. **The amount.** Whole agorot, one rounding place, no float. The sum the
   person saw is the sum that is taken: what happens when the price changed in
   between? 0 and negative are refused on the
   server, and above the total where we charge or refund (a business may log more
   than the total as a payment it got, on purpose).
3. **Cancel, lower, refund** at each point: before the charge, after it, after
   the month was closed. Who gets money back, how much, and what stops a second
   refund or one larger than what was paid?
4. **Who and when.** Only the business it belongs to, never `is_test`; only
   after approved terms and the written notice; days by the Israel clock.
5. **A step that fails in the middle.** Money moved and our save failed, or the
   reverse: which state is left, who hears about it, and does the next run repair
   it or charge again?
6. **The promise.** `docs/PRICING.md`, business terms §4 and the price page say
   the same as the code. Customers' money never enters Mehamakor's account
   (ADR-042 §5): a field, table or webhook that holds it is a blocker.

## Code that really charges (a payment provider)

7. **Declined, expired or cancelled card.** Nothing is marked paid, the person
   is told, and the retry has a limit.
8. **No answer** (time-out). It is "unknown", not "failed": ask the provider
   before charging again, with the same idempotency key.
9. **The provider's message (webhook).** Signature checked on the raw body
   before anything is read; the same message twice changes nothing; a late or
   out-of-order one does not move a paid row back; amount, currency and our
   reference are compared with our row and not trusted.
10. **The page the customer returns to is not proof.** Only the provider's
    signed message or a direct question to it marks a payment as paid.
11. **Refund and chargeback.** Full, partial, refused by the provider, made from
    the provider's own screen, and a chargeback weeks later.
12. **Receipt.** One for each payment that went through, none for a failed one,
    a negative one for a refund; a receipt that failed is tried again without
    charging again.
13. **Secrets and card data.** No card number, CVV or full token in our tables,
    logs, Sentry or emails; test keys and live keys cannot be mixed.
14. **Daily comparison** of the provider's list with ours. A difference reaches
    the admin.

A scenario in `tests/test_money_scenarios.py` that this diff builds moves there
from `None` to its test, in the same PR. That file checks only that the test
exists: read that it runs the scenario and would go red without the code. The
first one a provider client owes: with its switch off, a mocked client is never
called, from any route or job. A test that mocks the provider proves
our side only; it does not replace the run in the provider's sandbox.

Output: numbered list of real issues only, with file + line number. Then two or
three sentences in plain Hebrew, with no code terms: what changes for whom, what
was checked, what is still not known. They go on the `Money review:` line.
