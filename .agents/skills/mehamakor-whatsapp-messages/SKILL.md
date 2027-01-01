---
name: mehamakor-whatsapp-messages
description: "Use before writing or changing a WhatsApp message the site sends (Meta template)."
---

# WhatsApp messages the site sends

A message about the person's own order follows "The shape". A message that
tells customers about a business's news or offer (category MARKETING) follows
"A marketing message" first: the order shape makes it sound official.

Meta approves every template by hand, and a changed word is a new submission.
So the wording is right before Sapir sees it, and all changes go in one batch.
Whether a message should exist, and on which channel, is decided first by
`.claude/rules/notifications.md`.

## The shape

1. **Header:** the news, in a few words ("ההזמנה אושרה"). Up to 60 characters.
2. **Text:** one fact per line, "שם השדה: ערך". Only what the person needs now:
   who, what was ordered, how they get it, when, how much. Then, if there is
   something to do, one sentence that says what happens if they don't.
3. **Footer:** "צוות מהמקור".
4. **Buttons:** the address goes here, never in the text. The label says what
   opens ("לפרטי ההזמנה"), up to 25 characters. Reply buttons first, then links, three at
   most.

A one-time code has Meta's own fixed text and a copy button, with no link.

## A marketing message

In this order, before the first wording is written:

1. **Read real ones.** At least five messages that businesses like ours sent to
   their customers: what Sapir sent, WhatsApp groups, other sites. Note the
   first words and the last line. Never copy their names or numbers to the repo.
2. **Run `copywriting`,** then `hebrew-content-writer`. Say in the reply that
   both ran.
3. **Open with the news itself,** in the words a business would use ("השבוע
   אצל …", the product, the closing hour). Never "יש עדכון חדש".
4. **One sentence, one action.** The last line leads to the button and to
   nothing else.
5. **The law and Meta's rules come last,** as a check on a wording that already
   sounds like a person. What they add stays as short as it can be.
6. **Show Sapir two whole messages** as they look on the phone, with a
   recommendation, not one sentence at a time.

## Say each thing once

Read the header, the text and the buttons as one message. The next line never
says again what the line before it said, and the text never quotes a button:
"ענו בכפתור למטה", not "לחצו על "אני מגיע/ה לאסוף"".

## Before Sapir sees it

1. Check each sentence against the code: is it true for a pickup, a delivery, a
   parcel, a custom request, an order with no hour yet, one already paid?
2. Write the batch as `templates.json` (Meta's shape, with samples) and run, from
   `backend/`: `python -m app.services.whatsapp_template_lint <file>`. It has to
   end with `0 problems`. It cannot see one thing said twice in other words:
   read for that yourself.
3. Look for a template that says the same already, in
   `whatsapp_template_bodies.py` and in open PRs that change it.
4. `hebrew-content-writer` on every new sentence.
5. Draw the messages as they look on the phone and look at the picture. Send it
   with the exact text, and name the sentences that are new.

## After she approves

The thread that has Sapir's Chrome submits, one template first and then the
rest. The text goes into `whatsapp_template_bodies.py` letter for letter, its
buttons into `META_BUTTONS`, and the code uses it only once Meta approved it.
A button that opens an order is tried with one real test message first.

## Gotchas

- 30/12/2026: Sapir turned down the wording of the update alert again and again
  ("למה צריך את כל הרשמי"). It was written from the law and Meta's rules, with
  no real message beside it and without `copywriting`, because this skill spoke
  only of order messages.
- The checker before 30/12/2026 (PR 8440) read only its standard input: given a
  file name on an old branch it checked an empty text and printed `OK`. Trust
  only the line `N templates, 0 problems`.
- Reply buttons and a link button in one message: several guides say WhatsApp on
  a computer does not show it, one says it does, and Meta's page is blocked here
  (30/12/2026). Open one real test message on a computer before relying on it.
- 30/12/2026: the pickup reminder said "אשרו בכפתור "אני מגיע/ה לאסוף"" right
  above a button with those words, and ten of 24 new texts said something twice.
  Every automatic check passed; Sapir saw it in the picture.
- 09/12/2026: the word "קוד" in a text made Meta suggest the one-time-code
  category. Write "מספר".
- 21/11 and 30/12/2026: "מציע שינוי" and "יחזור אליכם עם מחיר" were filed as
  marketing. Say what happened to the person's own order, with its details, in
  the text itself and not only in the header. A new wording is a new version;
  a review can also be asked for in Business Support.
- 18/11/2026: two texts were blocked for too many details in too few words.
