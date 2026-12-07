# MEH-2109 phase 2: Markdown twins (local `next build` + `next start`, 07/12/2026)

No pixels change in this PR; the evidence is what an agent gets back.
Run on commit aea4f4d with `NEXT_PUBLIC_API_URL=http://localhost:8000`, port 3123.

| Request | Status | Content-Type | Body starts |
|---|---|---|---|
| GET /about.md | 200 | text/markdown; charset=utf-8 | `# פעם היה צריך לדעת את מי לשאול. עכשיו כבר לא` |
| GET /en/about.md | 200 | text/markdown; charset=utf-8 | `# You used to need to know who to ask. Not anymore` |
| GET /map.md | 200 | text/markdown; charset=utf-8 | `# מפת בתי עסק מקומיים` |
| GET /en/map.md | 200 | text/markdown; charset=utf-8 | `# Map of local food businesses` |
| GET /join/pricing.md | 200 | text/markdown; charset=utf-8 | `# מחירון לבתי עסק: חינם להצטרף…` |
| GET /index.md (existing route) | 200 | text/markdown; charset=utf-8 | `# מהמקור` |
| GET /pricing.md (existing route) | 200 | text/markdown; charset=utf-8 | `# מחירון לבתי עסק…` |
| GET /llms.md (existing route) | 200 | | |
| GET /__ora-404-probe.md | 404 | text/markdown; charset=utf-8 | `# לא מצאנו את הדף הזה` |
| GET /about (the page) | 200 | text/html; charset=utf-8 | `<!DOCTYPE html>` |
| GET /sitemap.xml | 200 | application/xml | |

Not covered: `/__ora-404-probe` without `.md` still answers the HTML 404
(the [slug] page's notFound()); a Markdown body there would mean
content negotiation on every 404, which this PR does not do.
