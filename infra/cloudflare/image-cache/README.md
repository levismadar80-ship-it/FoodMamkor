# image-cache Worker (img.mehamakor.co.il)

Serves the WebP copies that `backend/app/services/image_mirror.py` writes to
the R2 bucket `mehamakor-images` (MEH-4190). The site builds the URLs in
`frontend/lib/cloudinary.js`.

- `GET /<crop>/w<width>/<path after /upload/>`: the copy from R2, cached by
  the browser for a year (the path carries the Cloudinary version).
- No `w1920` copy (the source is 1200 wide or less): the `w1200` copy, kept an
  hour.
- No copy yet: `302` to the same shape on `res.cloudinary.com`, `no-store`.
  The Worker never fetches or caches Cloudinary itself: the Free plan's AUP
  §4.2 forbids a CDN or cache in front of Cloudinary.
- `GET /tiles/<version>/<he|en>/<z>/<x>/<y>.webp`: one tile of the map
  background, read out of a pack file in the same bucket under
  `tiles/<version>/` and kept in the edge cache (MEH-953). How the packs are
  made and uploaded: `scripts/map-tiles/README.md`. Outside the drawn area: a
  plain land-coloured tile. A version whose `ready.txt` is not in the bucket:
  `404`, and the site shows OpenStreetMap's tiles.
- `GET /people/[test/]<kind>/<20 hex>/<32 hex>.jpg`, kind one of `reviews`,
  `avatars`, `owners`, `praise`, `orders`, `consent` (the first, `praise` and `orders` also as
  `<32 hex>-320.jpg`): a photo of a person (MEH-4837, MEH-4839). The browser keeps it a
  day. It is stored nowhere else, so a missing one is `404`, never a redirect.
- `GET /photos/[test/]<20 hex>/<32 hex>.jpg` (or `.png`): a new photo of a
  business (MEH-4225). Its sizes are beside it: `<32 hex>/<crop>-w<width>.webp`,
  `<32 hex>/og.jpg`, `<32 hex>/post.jpg`. A size that is not there yet is
  answered with the photo itself, kept for a minute. A missing photo is `404`,
  never a redirect. A deleted photo waits 30 days under `deleted/`, which the
  Worker never serves.
- Anything else: `404`. Only `GET` and `HEAD`.

## Deploy

Cloudflare dashboard → Workers & Pages → `image-cache` → edit code: paste
`worker.js`. Settings → Bindings: R2 bucket `mehamakor-images` as `IMAGES`.
Settings → Domains: `img.mehamakor.co.il`. Or, with wrangler and an API token:
`npx wrangler deploy` from this folder (`wrangler.jsonc`).

Check after a deploy: a key that exists → 200 `image/webp` (`image/jpeg` for
`/og/w1200/…`, the link-preview copy, MEH-4190 14/12); a missing one →
302 to `res.cloudinary.com`; `/tiles/v1/he/7/76/51.webp` → 200 `image/webp`
once the packs are uploaded; a `/people/…` or `/photos/…` address that does not exist → 404
with no `Location`; `/dfzpscjks/image/upload/...` (the old proxy
path) → 404.
