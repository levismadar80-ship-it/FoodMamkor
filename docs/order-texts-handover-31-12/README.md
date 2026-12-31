# Order texts in WhatsApp: handover, 31/12/2026

This branch only carries files and is never merged. It goes with `docs/merge-handover-31-12/README.md`
(branch `feature/meh-4467-merge-handover`), which says how merging works now.

## Two branches, no PR yet
| Order | Branch | Body | Title | When |
|---|---|---|---|---|
| 1 | `feature/meh-4467-whatsapp-buttons` | `bodies/buttons.md` | feat(orders): order texts in WhatsApp with a button, switched off (MEH-4467) | after group 2 is on staging |
| 2 | `feature/meh-4467-order-ready-map` (contains 1) | `bodies/map.md` | feat(orders): a map in «ready for pickup», switched off (MEH-4467) | after 1, and after the pause on new order features (3/1 to 10/1) |

Everything in both is switched off: nothing changes for a customer or a business when they land.

## Group 2 has 8 failing server tests of its own: fix them there first
Run on `feature/meh-4467-next-2` at 7f77fe01af alone, without these branches. Whether group 1 has
any of them was not checked.
1. `test_delete_with_everything_attached`, 3 cases: rows of `contact_messages` outlive the deleted
   person or business. This is about privacy: fix the code, or give a reason.
2. `test_meh3247_shared_image_destroy::test_every_image_column_says_whether_it_shows_people`: the
   list of image columns is off by one (`social_posts.story_image_url` / `users.avatar_url`).
3. `test_meh3350_heartbeat_logging::test_every_heartbeat_slug_is_classified`:
   `held-post-alerts-morning` is listed and no job uses it.
4. `test_meh4210_consent_wording_pinned`: the newsletter consent wording changed under the key
   `2026-12-footer-v10`; it needs a new key and a new pin.
5. `test_meh4467_logout_ends_session::test_every_sign_in_ends_the_session_before_it`:
   `update_profile` is not on the list.
6. `test_order_message_register::test_every_message_about_orders_outside_the_outbox_is_on_the_list`:
   delete the row `"change_notices"` in `OUTSIDE`, `tests/order_message_register.py` (its import went
   out in fc03b9034b).

## Joining branch 1 with staging after group 2
Conflicts met when this was tried on 31/12, and what was right:
- `.claude/rules/notifications.md` and `OrderCustomerMessagesCard.test.jsx`: group 2's side.
- `product_order_outbox.py`: this branch (`with_buttons`), and keep what group 2 added around it.
- `whatsapp-kind-emails.json` and `tests/test_order_message_register.py` (the `ast.Call` branch): this branch.
- `docs/features/product-orders.md` and `brand-lexicon-baseline.txt`: both sides.
- Migration `f3a8c1e6d4b9`: set `down_revision` to the one head group 2 leaves (`e4a7c1f9b3d6` on
  31/12), in the docstring too. Then one head only.
- `file-size-ratchet` is red until group 2 is on staging, and passes after.

## Before opening each PR
Run `scripts/pr/check-body.sh`. Measured without group 2 it also asks for `Big sites`, `Screens`,
`Screenshots`, `Self-check`, `Screen order` and `Replaces`: those are about files of 8242
(`OrderCustomerMessagesCard.jsx`, `.claude/rules/notifications.md`), which should leave the diff
once group 2 is on staging. If one is still asked for, look at how that file was joined.

## Checked
- On the tip of branch 2, which contains 1: 205 related server test files, 4,725 passed.
- Joined with group 2: the same files gave 4,790 passed and 8 failed, the 8 above. The reminder was
  corrected after that run, and the 8 files closest to it were run again on the joined tree: all
  pass once the `change_notices` row is gone.
- `file-size-ratchet` passes on the joined tree.
- Not run: the full CI, the site's own tests, a browser.
- Once, with three suites running together, `test_3_concurrent_index_recipe_survives_an_open_writer`
  (`test_meh4275_migration_lock_timeout`) failed on a lock timeout and passed when run again. The
  cause was not looked for; load is a guess.

## After it is live
Not for the merging thread: the thread "Decide on sharing order status" sends one real message to
Sapir, checks the button on a phone and on a computer, and only then are the switches turned on.
Do not turn on `ORDER_BUTTONS_LIVE`, `REMINDER_BUTTONS_LIVE` or `READY_MAP_LIVE` before that.
