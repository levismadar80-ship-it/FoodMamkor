# image-cache Worker (img.mehamakor.co.il)

Serves the WebP copies that `backend/app/services/image_mirror.py` writes to
the R2 bucket `mehamakor-images` (MEH-4190). The site builds the URLs in
`frontend/lib/cloudinary.js`.

- `GET /<crop>/w<width>/<path after /upload/>`: the copy from R2, cached by
  the browser for a year (the path carries the Cloudinary version).
- No copy yet: `302` to the same shape on `res.cloudinary.com`, `no-store`.
  The Worker never fetches or caches Cloudinary itself: the Free plan's AUP
  §4.2 forbids a CDN or cache in front of Cloudinary.
- Anything else: `404`. Only `GET` and `HEAD`.

## Deploy

Cloudflare dashboard → Workers & Pages → `image-cache` → edit code: paste
`worker.js`. Settings → Bindings: R2 bucket `mehamakor-images` as `IMAGES`.
Settings → Domains: `img.mehamakor.co.il`. Or, with wrangler and an API token:
`npx wrangler deploy` from this folder (`wrangler.jsonc`).

Check after a deploy: a key that exists → 200 `image/webp` (`image/jpeg` for
`/og/w1200/…`, the link-preview copy, MEH-4190 14/12); a missing one →
302 to `res.cloudinary.com`; `/dfzpscjks/image/upload/...` (the old proxy
path) → 404.
