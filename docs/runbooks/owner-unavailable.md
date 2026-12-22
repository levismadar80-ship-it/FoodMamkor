# Runbook: the owner is unavailable

For the person the owner chose to step in. It says what runs by itself, what
has a deadline and where each account is. It holds no secrets and no names:
the repo is public.

## Setup (by the owner, once a year)

- [ ] One chosen person knows about this page.
- [ ] Emergency access for that person in a password manager, with a waiting
      period.
- [ ] Google [Inactive Account Manager](https://myaccount.google.com/inactive)
      on the Google accounts behind the site, with the same person as contact.

## What keeps running without anyone

The site, the database, daily backups and the weekly restore check, email
sending and the uptime probe. Nothing needs a daily action to stay up.

## What stops on a date

| What | Where to look |
|---|---|
| Domains, tokens, certificates | [ACCESS.md §9](../ACCESS.md) (dates and who renews) |
| Paid services (a card that expires stops them) | Vercel, Railway, GitHub, Claude: each account's billing page |

If the `mehamakor.co.il` domain or the Railway plan lapses, the site is down.
Those two come first.

## What waits for a person

New businesses, content reports and customer requests to delete their data.
They gather in `/admin` and wait. A privacy request has a legal deadline, so
read the contact mailbox first.

## In the first hour

1. Open the site and `/admin`. If the site works, nothing is urgent.
2. Site down: [UPTIME.md](./UPTIME.md). Suspected break-in:
   [security-incident.md](./security-incident.md).
3. Every account and what it holds: [ACCESS.md §5](../ACCESS.md).
4. Do not release, delete or change DNS. A release can wait; a wrong DNS
   change takes the site and the email down together.
