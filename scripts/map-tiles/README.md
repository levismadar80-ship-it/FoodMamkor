# Our own map background

Every map on the site shows a quiet background with place names in the page's
language (MEH-953). The pictures are drawn once with these scripts, kept in R2
beside the photos, and served by the `image-cache` Worker. Visitors download
plain images: no map engine, no key, no per-view cost.

`frontend/lib/basemap.js` holds the address and the zooms. When our tiles do not
load, the maps show OpenStreetMap's tiles instead.

## Drawing a new version

Needed when the look changes (`style.json`) or the roads and names have become
old. It takes a few hours on 4 cores and about 5 GB of disk.

1. A new, empty work folder outside the repo (an old one keeps its finished
   drawings and downloaded map data, so nothing would change), with the drawing tools in it:
   `mkdir -p <work>/deps && npm --prefix <work>/deps i maplibre-gl@6.23.1 sharp`.
   Playwright with Chromium has to be installed too.
2. `node render.mjs --work <work> --worker 0/4`, and the same for `1/4`, `2/4`,
   `3/4`, side by side. Safe to stop and start again. `--only z/x/y,…
   --shots <dir>` draws a sample and keeps the uncut pictures.
3. `node seams.mjs --work <work> --shots <dir>` on a sample of neighbours: a
   name may not be cut where two drawings meet.
4. `node pack.mjs --work <work> --version v2`. It stops if a tile is missing.
5. Check the daily request limit of the Cloudflare plan first: tiles and photos
   share one Worker. Upload `<work>/upload/tiles/v2/` to the bucket `mehamakor-images` under
   `tiles/v2/`, `ready.txt` last. It lists the packs; until it is there the Worker
   answers 404 for the version, and a listed pack that is missing is a 503.
6. Change `VERSION` in `frontend/lib/basemap.js` to `v2`. The old version stays
   until no open page uses it.

## Where the data comes from

Roads, water, borders and names: OpenStreetMap, through the free tiles of
[OpenFreeMap](https://openfreemap.org) (OpenMapTiles schema). The credit on the
map names all three; it is a condition of the licence. A place with no Hebrew
name is left out on the Hebrew map, not shown in another alphabet.
