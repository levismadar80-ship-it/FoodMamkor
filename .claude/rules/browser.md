---
paths:
  - "frontend/hooks/useUnsavedGuard.js"
  - "frontend/app/*/admin/**"
  - "docs/MCP.md"
  - ".claude/hooks/agent_guardrails.py"
---

# Sapir's Chrome — one keeper thread, one tab, closed at the end

Every thread in the project drives the same Chrome on Sapir's PC (Claude in
Chrome). On 27/11 it froze and blocked four threads at once (MEH-3954). Read
this before the first `mcp__claude-in-chrome__*` call. The WhatsApp keeper
rule (one sender at a time) still applies on top of this one.

## Why it piled up (from the tool contracts, not a guess)

- `tabs_context_mcp` with `createIfEmpty` opens a **new window** with its own
  tab group for every session. Ten threads = ten windows.
- The tool's own guidance says each conversation opens a new tab and never
  reuses one, so a thread that navigates five times can leave five tabs.
- `tabs_close_mcp` closes only the calling session's tabs. A thread that ends
  without closing leaves a window **no other thread can close**.
- A dirty edit tab held a native dialog: `useUnsavedGuard`
  (`frontend/hooks/useUnsavedGuard.js`) adds `beforeunload` ("לעזוב את
  האתר?") and a `window.confirm` on any link click. While it is open, every
  mehamakor.co.il tab in that Chrome hangs on "בטעינה…" (one renderer), and
  `tabs_close_mcp` cannot close it. It froze Chrome again on 03/12, rule or
  no rule, so since MEH-4240 the admin edit page no longer uses it (the
  in-page list of unsaved sections stays). The owner's dashboard still does.
- Nothing capped how many threads drove the browser at once. Several Claude
  sessions on one Chrome fight over its tabs and the extension dies under the
  load (anthropics/claude-code #39637); tabs never close when a session ends
  (#104190). Neither has an upstream fix (checked 04/12).
- The lease rule of 27/11 (two threads at a time) was never used: on 03/12 the
  lease folder was still empty when Chrome froze three times. Repo hooks
  cannot enforce it either: measured 03/12, `.claude/settings.json` hooks do
  not run in project thread sessions. Cause found 06/12 (MEH-4377): threads
  read no folder settings at all; since 07/12 the environment setup script
  installs them as managed settings, which threads do load (measured;
  security.md "Runtime guardrails in threads").

## 1. Use her Chrome last

Pick the first that can do the job:

1. API or connector (GitHub, Linear, Drive, Vercel, Railway, Graph API, prod
   `GET /api/*`). For prod `/admin` work this includes the admin connector
   (`https://mehamakor.co.il/api/mcp/admin`, docs/MCP.md "The admin server"):
   reading the review queue, any business, leads, the audit log and the
   counters; adding and updating leads; making a prefill link; creating and
   editing a draft page with no owner (its details and order settings, adding
   a product or an event, making a preview link); and the `admin_prepare_*`
   checks before an owner invite, a claim link, a publish
   with consent or a thank-you. Look in your tool list for its tools first.
   While they are missing (the switch is off, or Sapir's weekly passkey
   approval lapsed), say so in the report; don't fall back to Chrome for
   something the connector would do once it is back, unless the task can't
   wait.
2. Cloud Playwright in the sandbox: staging with the bypass and the demo
   accounts (testing.md "Driving Playwright against staging"), prod public
   pages.
3. The built-in Claude Browser on her PC (`mcp__remote-devices__Claude_Browser__*`)
   for public sites and research.
4. Her Chrome, only for what is signed in there and nowhere else: WhatsApp
   Web, Facebook / Instagram, Meta / Google consoles, and the prod `/admin`
   steps the admin connector doesn't cover (a logo or photo that is a file
   on her computer rather than a link on the web, a product's photo,
   approving or rejecting a business, and anything on a page that is not an
   ownerless draft; on an ownerless draft the connector edits and removes
   products and events and sets the logo and gallery from picture links,
   since 16/12). The presses that reach a person or go live
   (owner invite, claim link, publish with consent, thanking a suggester)
   are not in the connector, by Sapir's choice (11/12: "tap only outward
   actions"): a thread checks one with its `admin_prepare_*` tool and gives
   her the `open_url` to press.

## 2. Only the keeper thread touches Chrome (Sapir 04/12)

One thread, "Collect everything needing Sapir's Chrome" (since 22/12), is the
only one that calls `mcp__claude-in-chrome__*` or drives her Chrome in any other
way. Project memory (`chrome-keeper`) has its id. Other files say "שרשור הכרום".

- Any other thread sends the keeper the task with `message_thread`: the URL,
  what to do, what to read back. Then it waits for the answer. It never opens
  Chrome itself, not even for one quick look.
- The keeper works one task at a time, in the order they arrive, and answers
  each thread when its task is done.
- WhatsApp sends go through the keeper too (memory `whatsapp-web-lock`).
  Since MEH-4377 the gate blocks typing a message on a messaging site until
  its text is in the approvals ledger. The thread that got Sapir's approval
  records it (`agent_guardrails.py approve`, security.md "Runtime guardrails
  in threads") before it hands the send to the keeper, and passes the exact
  approved text; the keeper types that text unchanged. Navigate the tab
  first, so the gate knows its site.
- If the keeper thread is closed, ask the coordinator who holds it now.

## 3. One tab, closed at the end

- Call `tabs_context_mcp` with `createIfEmpty` **once per session**. Then
  `navigate` that same tab for every page. Open a second tab only when two
  pages must be open together (an upload stitch), and close it right after.
- **End of every browser step: `tabs_close_mcp` on every tab you hold.**
  Closing the group's last tab removes its window. "I may need it later" is not a reason; reopening costs one call.
- Before the turn ends, `tabs_context_mcp` (no create) must show no tab of
  yours, or the reply says which tab is left open and why.

## 4. Edit pages: save before you leave

- Never `navigate`, close, reload or click a link in a tab with unsaved edits
  on `/producer/dashboard/edit|offer` (staging demo owner; it still has the
  dialog) or `/admin/producers/<id>/edit` (no dialog since MEH-4240, but the
  edits are lost). Save
  every section you touched (its own "שמירה", and "שמרו שינויים"), read the
  saved value back, then leave.
- To give up an edit, put the field back to its saved value first. If a dialog is already up, stop: the reply says "דיאלוג 'לעזוב את
  האתר?' פתוח בלשונית <id>", and the thread does not open another tab to get
  around it.
- Two admin clicks still open a native `confirm`: delete on `/admin/outreach`
  and save on `/admin/settings`. Click them only when that is the task, and
  answer the dialog in the same step.
- One `javascript_tool` call stays under 30 s (one file or one field per call).
- Prod admin: open the edit URL directly (`/admin/producers/<id>/edit`), not
  the list.

## 5. When Chrome is already stuck

Don't open anything new and don't retry in a loop. Tell the coordinator,
which tells Sapir in one line: which tab holds a dialog (click "עזיבה"), or,
for orphan windows no thread can close, close the extra Chrome windows (or
restart Chrome). This is the only browser step that is hers.

## Hooks in the keeper: probe before every send (20/12/2026)

The keeper thread (started 06/12, the "sapir domains" environment) sent two
Instagram messages on 20/12 with no hook running: the probe in security.md
printed, `/etc/claude-code/` and `/root/guardrails-setup.log` did not exist,
and the audit log has no line from it, nor any `mcp__claude-in-chrome__*` call
from any thread since 07/12. Its session reports `environment_kind: ccs` (a
fresh thread reports `anthropic_cloud`) after 74 worker restarts, so its
current container never ran the setup script. Why a restarted worker skips it
is unverified. So:

- The thread that sends runs the probe right before every send burst, not once
  per thread.
- If the probe prints, nothing is sent from that thread. The send goes to a
  fresh thread, which probes again, and the keeper is replaced by a new one
  (update the keeper line in project memory).

