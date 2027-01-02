# The map: what Mehamakor has, and where each thing sits

**Last reviewed:** 2026-12-22 (MEH-4777)

The first page to open when the question is «do we already have this, and
where?». It holds no facts of its own: each row points to the one place that
does ([ADR-035](./decisions/ADR-035-one-home-per-fact.md)). Big sites keep the
same two lists: a catalog of what exists and who owns it
([Backstage, Spotify](https://backstage.spotify.com/learn/backstage-for-all/3-software-catalog)),
and a content inventory of every place a text appears
([NN/g](https://www.nngroup.com/articles/content-audits/)).

## 1. What exists, by subject

| Looking for | Open |
|---|---|
| What the product is, its fixed rules, which document wins | [`CONTEXT.md`](./CONTEXT.md) (§3 for the order) |
| Brand, voice, which sentence goes where | [`BRAND.md`](./BRAND.md) (§1b), live copy in `frontend/messages/he.json` (past decisions to 11/2026: [`COPY_BANK.md`](./COPY_BANK.md)), writing style in [`COPY_STYLE.md`](./COPY_STYLE.md) |
| A decision and its reason | [`decisions/README.md`](./decisions/README.md) |
| Prices, commissions, the results threshold | [`PRICING.md`](./PRICING.md) |
| Design: colours, type, components | [`DESIGN.md`](./DESIGN.md), component catalog in [`../frontend/components/CLAUDE.md`](../frontend/components/CLAUDE.md) |
| Pages and features of the site | [`FEATURES.md`](./FEATURES.md), one file per feature in [`features/`](./features/README.md) |
| Code, API, database, env vars, jobs, CI, emails, analytics events, guards | [`ARCHITECTURE.md`](./ARCHITECTURE.md) §5, one row per kind |
| Outside services, and what breaks first | [`SYSTEM_MAP.md`](./SYSTEM_MAP.md) |
| Accounts, apps, secret names, expiry dates | [`ACCESS.md`](./ACCESS.md) |
| Who may change which data | [`DATA_OWNERSHIP.md`](./DATA_OWNERSHIP.md) |
| Privacy and terms | [`privacy/`](./privacy/README.md) |
| Legal and compliance papers, account details | Private Drive folder, never this repo: [`legal/README.md`](./legal/README.md) |
| Contacting businesses: messages, facts sheet, leads | [`outreach/README.md`](./outreach/README.md), the skill `mehamakor-daily-outreach` |
| Checks that run on a schedule | [`ops/recurring-checks.md`](./ops/recurring-checks.md) |
| What to do when something breaks | [`runbooks/README.md`](./runbooks/README.md) |
| Sapir's standing working rules | [`STANDING_RULES.md`](./STANDING_RULES.md) |
| Which user text describes which code | [`text-map.tsv`](./text-map.tsv) |
| What changed, and where work stands | [`CHANGELOG.md`](./CHANGELOG.md), `HANDOFF.md`, Linear |

`audits/`, `archive/`, `rules-history/`, `reports/`, `research/` and
`EXECUTION_PLAN.md` are history. Do not quote a rule or a number from them.

## 2. Every place that says what Mehamakor is

When the definition changes, walk this table from top to bottom. Kept by hand:
a new place that describes the site adds its row in the same PR. The full order
of steps: [decisions/README.md](./decisions/README.md) «When a decision changes».
A replaced sentence is blocked in every living file by
`retired-wording-guard.sh`; history (old decisions, audits, the copy bank,
the changelog) keeps the words of its time.

| Who reads it | Where | Held in | Kept true by |
|---|---|---|---|
| Google, AI tools | home meta description, structured data, `llms.txt` summary | `SITE_DESCRIPTION` in `frontend/lib/constants.js`, `seo.home.description` in `frontend/messages/*.json` | `adr011-tagline.test.js`, `organization-jsonld.test.js` |
| Google, AI tools | meta description of pages without their own | `seo.site.description`, `seo.site.description_types` | `adr011-tagline.test.js` (the first), `MetaDescriptionLength.test.js` (the second, length only) |
| Installed app | manifests | `frontend/public/manifest.json`, `frontend/public/manifest-en.json` | `organization-jsonld.test.js` (Hebrew) |
| AI tools | rest of `llms.txt` | `frontend/lib/llms-txt.json` | — |
| AI assistants (MCP) | server instructions | `backend/app/services/mcp_protocol.py`, `mcp_customer_tools.py`, `mcp_owner_tools.py`, `mcp_admin_tools.py` beside it | — |
| AI agents | catalogs and skill | `frontend/public/.well-known/` (`ai-catalog.json`, `ard.json`, `agent-skills/`) | — |
| MCP registry | registry entry | [`mcp/server.json`](./mcp/server.json) | — |
| Everyone, in conversation | the definition | [ADR-047](./decisions/ADR-047-site-today-marketplace-goal.md) | — |
| Visitors | home hero | `home.hero.title`, `home.hero.subtitle` | — |
| Visitors | About hero, shared-link card, footer | `CANONICAL_SENTENCE` in `frontend/lib/constants.js`, `about.consumer.hero.subheading`, `nav.footer.brand_line` | `CanonicalSentenceCopy.test.js` (About), `adr011-tagline.test.js` (card, footer) |
| Visitors | About page, share page | `about.consumer`, `share_page.intro`, `share_page.message` | — |
| Visitors, Google | browser and share titles, app name | `seo.site.title`, `seo.site.og_title`, `seo.site.twitter_title`, `name` in the manifests | — |
| Visitors, Google | descriptions of single pages | `seo.about`, `seo.login`, `seo.share`, `seo.join` | — |
| Visitors | terms of use | `terms.meta_description`, `terms.sections.service.body` | — |
| Businesses | sign-up page | `join.subhead` | — |
| Developers | MCP page | `mcp_docs.sections.about` | — |
| AI models we call | prompts that say what the site is | `backend/app/services/`: `llm_query_fallback.py`, `producer_recipe_moderation.py`, `experience_moderation.py`, `approved_edit_moderation.py`, `producer_risk.py`, `review_photos.py`, `owner_assistant.py`; `backend/app/routers/reviews.py` | — |
| Visitors | share images and logo lockups | image files that carry a slogan | — |
| Visitors | home closing block, «why local» page | `home.cta.body_l1`, `about_why_local.start_body` | — |
| Visitors | site assistant | `backend/app/routers/chat.py`, `backend/app/services/chat_shared.py` (`SYSTEM_PROMPT`) | — |
| Visitors | privacy policy | `privacy.sections.who.body` | — |
| Subscribers | email footer | `backend/app/routers/marketing.py`, `backend/app/services/delivery_waitlist.py`, `backend/app/services/holiday_campaigns.py` | — |
| New users | welcome email | `backend/app/services/auth_emails.py` | — |
| Businesses | share message after sign-up | `auth.register.producer.success.share_msg` | — |
| Businesses | draft page «what is Mehamakor» | `draft_preview.about` | — |
| Businesses | outreach messages, call script | `.agents/skills/mehamakor-daily-outreach/references/messages.md`, [`outreach/call-script.md`](./outreach/call-script.md) | `outreach-wording-guard.sh` (skill only), `fee-promise-guard.sh`; banned phrases only |
| Agents that write for us | internal context | [`CONTEXT.md`](./CONTEXT.md) §1, [`BRAND.md`](./BRAND.md) §1, [`PROJECT_INSTRUCTIONS.md`](./PROJECT_INSTRUCTIONS.md), `.agents/product-marketing-context.md`, `.impeccable.md`, `README.md`, [`DESIGN.md`](./DESIGN.md) | `doc-freshness-guard.sh` (review date of the first three) |

No test sees these. «Last checked» is the month a person or a thread last read
the place against the definition.

| Who reads it | Where outside the repo | Last checked |
|---|---|---|
| Followers | Instagram, Facebook and other profile bios (accounts: [`ACCESS.md`](./ACCESS.md) §5b) | not since the 12/2026 change |
| Searchers | Google Business profile, if one is open | not since the 12/2026 change |
| Businesses | WhatsApp templates held by Meta (copy: `backend/app/services/whatsapp_template_bodies.py`) | 12/2026; six new versions (MEH-4407) |
| Followers | saved captions and planned posts in the social tools | not since the 12/2026 change |
| AI tools | registries and directories that copied our description | not since the 12/2026 change |
| Claude in the project | the pasted copy of [`PROJECT_INSTRUCTIONS.md`](./PROJECT_INSTRUCTIONS.md) in the project settings | 12/2026; pointers only since 30/12 |
| Sapir and whoever she shares with | documents in her Google Drive | 12/2026 |

## 3. What lives outside the repo

| What | Where | Notes |
|---|---|---|
| Tasks | Linear, team Mehamakor | live state, never copied here |
| Leads and outreach state | Google Sheet `mehamekor_producers` | [`outreach/README.md`](./outreach/README.md) |
| Documents for Sapir | her Google Drive | working papers; a rule, a price or a product fact is a link to the repo, never a copy (ADR-035) |
| Old brand files | Drive, «03-Brand-Hub» | archive; the repo decides |
| QA screenshots | Drive, `QA-evidence` | [`STANDING_RULES.md`](./STANDING_RULES.md) |
| Social plan | one board: https://claude.ai/artifact/JvjzeVxSGqE6zC2FRtuGb7 | every social update goes in it, never in a new document; later ideas: Linear, label «סושיאל» |
| Conversations with businesses | one app, «שיחות מהמקור»: https://claude.ai/artifact/UVDpHtYNnFCSry5LZqdStQ | its wordings are copied from the skill `mehamakor-daily-outreach`: change the skill first, then the app |
| Business photos | Cloudinary | restore steps: [`runbooks/MEDIA-RESTORE.md`](./runbooks/MEDIA-RESTORE.md) |
| Database copies | Cloudflare R2 | [`BACKUPS.md`](./BACKUPS.md) |
