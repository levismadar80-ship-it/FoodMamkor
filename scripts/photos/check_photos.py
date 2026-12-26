#!/usr/bin/env python3
"""Check a business's photos before they go on its page, and fix copies.

Why (MEH-4816): on 25/12 a look at the 114 photos of the 34 live businesses
found 17 that were screen captures (empty bars at the sides, a strip of
the browser's scrollbar), and covers that were not the best photo of the set.
The first photo is the one on the card, so which one it is matters most.

What it says about each photo: side bars, small, blurry, dark, mostly plain
(a logo or a graphic), the same photo twice; and when another photo is clearly a
better first one (size, sharpness, light, how much of it the card shows).
It does NOT know what is in a photo: look at the sheet before you act on it.

  python3 scripts/photos/check_photos.py <file|link> ... --out DIR
  python3 scripts/photos/check_photos.py --list photos.tsv --out DIR
      photos.tsv: one photo a line, «business<TAB>file or link»
  --fix   also writes fixed copies to DIR/fixed: bars cut off, and a dark photo
          made a little lighter. No colour filter, nothing about the food is
          changed, nothing is uploaded, and the original file is not touched.

Links to our own photos are read from img.mehamakor.co.il, never from
Cloudinary (its Free plan counts every download, MEH-4190). Needs Pillow only.
Exit code: 0, or 2 when a photo could not be read.
"""

from __future__ import annotations

import argparse
import io
import math
import re
import sys
import urllib.request
from dataclasses import dataclass, field
from pathlib import Path

from PIL import Image, ImageCms, ImageDraw, ImageFilter, ImageOps, ImageStat

GOOD_SIDE = 720  # Google Business asks for 720x720
MIN_SIDE = 480  # below this a phone's card (up to 430 points wide) is blurry
BAR_NOISE = 4.0  # a JPEG's plain bar is not perfectly flat
MIN_BAR = 0.01  # a thinner edge is a border, not worth a cut
STRIP_MAX = 0.025  # a scrollbar is 10-25 px of a 1200 px capture
BLURRY = 60.0
CLEARLY_BETTER = 8.0  # points; less than that, the order the business chose stays
DARK_MEAN = 80
DARK_TARGET = 105
LAPLACE = ImageFilter.Kernel((3, 3), (0, 1, 0, 1, -4, 1, 0, 1, 0), 1, 128)
OURS = re.compile(
    r"^https?://(?:res\.cloudinary\.com/dfzpscjks/image/upload/(?:[^/,_]*[,_][^/]*/)*"
    r"|img\.mehamakor\.co\.il/[a-z0-9]+/w\d+/)((?:v\d+/)?mehamakor/.+)$"
)


@dataclass(eq=False)
class Photo:
    business: str
    source: str
    image: Image.Image
    box: tuple[int, int, int, int]
    notes: list[str] = field(default_factory=list)
    score: float = 0.0
    look: int = 0


def link_to_read(source: str) -> str:
    ours = OURS.match(source)
    if ours:
        return f"https://img.mehamakor.co.il/o/w1200/{ours[1]}"
    if "res.cloudinary.com/dfzpscjks/" in source:
        raise ValueError("our own photo, in a link this script does not know")
    if not source.startswith("https://"):
        raise ValueError("only https links are read")
    return source


def read(source: str) -> Image.Image:
    if "://" in source:
        # Cloudflare answers 403 to Python's own User-Agent.
        ask = urllib.request.Request(  # noqa: S310 (link_to_read: https only)
            link_to_read(source), headers={"User-Agent": "mehamakor-photo-check"}
        )
        with urllib.request.urlopen(ask, timeout=20) as r:  # noqa: S310
            raw = r.read(30_000_000)
    else:
        raw = Path(source).read_bytes()
    img = ImageOps.exif_transpose(Image.open(io.BytesIO(raw)))
    if img.mode.startswith("I"):  # 16-bit grey: convert() would clip it to white
        img = img.convert("I").point([v // 256 for v in range(65536)], "L")
    profile = img.info.get("icc_profile")
    if profile and img.mode in ("RGB", "CMYK"):
        try:
            img = ImageCms.profileToProfile(
                img,
                ImageCms.ImageCmsProfile(io.BytesIO(profile)),
                ImageCms.createProfile("sRGB"),
                outputMode="RGB",
            )
        except ImageCms.PyCMSError:
            pass  # a broken profile: browsers ignore it too
    if img.mode in ("RGBA", "LA", "P"):
        img = img.convert("RGBA")
        flat = Image.new("RGB", img.size, "white")
        flat.paste(img, mask=img.getchannel("A"))
        return flat
    return img.convert("RGB")


def _plain_columns(img: Image.Image) -> int:
    """How many columns from the left are flat from top to bottom. The colour
    may change between columns, and a scrollbar at the very edge of a wider bar
    counts as part of it (a dark page with its scrollbar)."""
    most = max(6, int(img.width * STRIP_MAX))
    strict = None
    for x in range(img.width):
        column = img.crop((x, 0, x + 1, img.height))
        if max(ImageStat.Stat(column).stddev) <= BAR_NOISE:
            continue
        strict = x if strict is None else strict
        if x > most or not _mostly_flat(column.convert("L").tobytes()):
            return x if x > most else strict
    return img.width


def _strip(img: Image.Image) -> int:
    """Width of a scrollbar strip on the left edge of `img` (mirror it for the
    right edge): narrow, grey or white, flat apart from the scrollbar's own
    handle, and parted from the photo by a hard line. 0 when there is none."""
    most = max(6, int(img.width * STRIP_MAX))
    edge = img.crop((0, 0, most + 1, img.height))
    gray = edge.convert("L")
    columns = [gray.crop((x, 0, x + 1, img.height)).tobytes() for x in range(most + 1)]
    width = 0
    while width <= most and _mostly_flat(columns[width]):
        width += 1
    if not 5 <= width <= most:
        return 0
    # A scrollbar has a handle. A plain strip may be a wall or a door frame.
    if not any(_spread(c) > 15 for c in columns[:width]):
        return 0
    inside = edge.crop((0, 0, width - 1, img.height))
    red, green, blue = ImageStat.Stat(inside).median
    if max(red, green, blue) - min(red, green, blue) > 12:
        return 0
    # The step may be soft over two or three columns once an image was resized.
    before, after = columns[width - 3], columns[min(width + 2, most)]
    far = sum(abs(p - q) > 8 for p, q in zip(before, after, strict=True))
    return width + 1 if far > 0.7 * img.height else 0


def _spread(column: bytes) -> float:
    mean = sum(column) / len(column)
    return math.sqrt(sum((v - mean) ** 2 for v in column) / len(column))


def _hard_edge(img: Image.Image, bar: int) -> bool:
    """Does the photo start all along the bar's edge? On a product shot with a
    white background only the product's own rows do."""
    if not 3 <= bar < img.width - 6:
        return False
    gray = img.convert("L")
    colour = sorted(gray.crop((bar - 3, 0, bar - 2, img.height)).tobytes())
    middle = colour[len(colour) // 2]
    inside = gray.crop((bar + 3, 0, bar + 4, img.height)).tobytes()
    return sum(abs(v - middle) > 8 for v in inside) > 0.6 * len(inside)


def _mostly_flat(column: bytes) -> bool:
    middle = sorted(column)[len(column) // 2]
    return sum(abs(v - middle) <= 6 for v in column) > 0.65 * len(column)


def photo_box(img: Image.Image) -> tuple[int, int, int, int]:
    """The photo without bars or a scrollbar strip round it."""
    w, h = img.size
    left = _strip(img)
    right = w - _strip(ImageOps.mirror(img))
    inner = img.crop((left, 0, right, h))
    bar_l = _plain_columns(inner)
    if bar_l == inner.width:  # one flat colour: nothing to cut to
        return (0, 0, w, h)
    mirrored = ImageOps.mirror(inner)
    bar_r = _plain_columns(mirrored)
    # A bar comes in pairs. One flat side alone is often the photo's own
    # background (a product on a white table).
    if (
        min(bar_l, bar_r) >= w * MIN_BAR
        and _hard_edge(inner, bar_l)
        and _hard_edge(mirrored, bar_r)
    ):
        left, right = left + bar_l + 2, right - bar_r - 2
    return (left, 0, right, h)


def sharpness(img: Image.Image) -> float:
    """The sharpest part of the photo: a soft background is not a blurry
    photo."""
    small = img.convert("L")
    small.thumbnail((512, 512))
    lap = small.filter(LAPLACE)
    w, h = lap.size
    tiles = [
        lap.crop((w * i // 4, h * j // 4, w * (i + 1) // 4, h * (j + 1) // 4))
        for i in range(4)
        for j in range(4)
    ]
    return sorted(ImageStat.Stat(t).var[0] for t in tiles)[-3]


def crop_text(photo: Photo) -> str:
    """The same cut as a Cloudinary transformation, for a copy made there from
    the photo's own link. Our photos are measured on a copy up to 1200 wide, so
    a larger original is brought to that width first."""
    x, y, right, bottom = photo.box
    cut = f"c_crop,x_{x},y_{y},w_{right - x},h_{bottom - y}/q_95"
    return f"c_limit,w_1200/{cut}" if OURS.match(photo.source) else cut


def _fingerprint(img: Image.Image) -> int:
    g = img.convert("L").resize((9, 8), Image.Resampling.LANCZOS).tobytes()
    bits = (g[r * 9 + c] > g[r * 9 + c + 1] for r in range(8) for c in range(8))
    return sum(1 << i for i, b in enumerate(bits) if b)


def _plain_share(img: Image.Image) -> float:
    small = img.convert("L").resize((64, 64))
    hist = small.histogram()
    return max(sum(hist[i : i + 6]) for i in range(251)) / 4096


def judge(photo: Photo) -> None:
    w, h = photo.image.size
    img = photo.image.crop(photo.box)
    if photo.box != (0, 0, w, h):
        photo.notes.append("bars")
    side = min(img.size)
    if side < MIN_SIDE:
        photo.notes.append("too small")
    elif side < GOOD_SIDE:
        photo.notes.append("small")
    sharp = sharpness(img)
    if sharp < BLURRY:
        photo.notes.append("blurry?")
    light = ImageStat.Stat(img.convert("L")).mean[0]
    if light < DARK_MEAN:
        photo.notes.append("dark")
    plain = _plain_share(img)
    if plain > 0.6:
        photo.notes.append("plain/logo?")
    kept = min(img.width / img.height / (4 / 3), img.height / img.width * (4 / 3))
    photo.look = _fingerprint(img)
    photo.score = round(
        35 * min(1, side / GOOD_SIDE)
        + 25 * min(1, math.log10(1 + sharp) / 3)
        + 25 * kept  # what the 4:3 card shows of it
        + 15 * (1 - min(1, abs(light - 130) / 90))
        - (40 if plain > 0.6 else 0),
        1,
    )


def lighter(img: Image.Image) -> Image.Image:
    """A dark photo, lifted in the middle tones; black and white stay put and
    every channel moves together, so no colour shift."""
    light = ImageStat.Stat(img.convert("L")).mean[0]
    if light >= DARK_MEAN:
        return img
    gamma = max(0.7, math.log(DARK_TARGET / 255) / math.log(max(light, 1) / 255))
    return img.point([round(255 * (v / 255) ** gamma) for v in range(256)] * 3)


def _mark_repeats(photos: list[Photo]) -> None:
    for i, p in enumerate(photos):
        for q in photos[:i]:
            if (p.look ^ q.look).bit_count() <= 6:
                p.notes.append("repeat")
                p.score -= 30
                break


def sheet(photos: list[Photo], first: set[int], path: Path) -> None:
    """Every photo as it would be used. The number is the one in the report:
    Pillow's built-in font has no Hebrew."""
    cols, cw, ch = 6, 240, 215
    out = Image.new("RGB", (cols * cw, -(-len(photos) // cols) * ch), "white")
    draw = ImageDraw.Draw(out)
    for i, p in enumerate(photos):
        t = p.image.crop(p.box)
        t.thumbnail((cw - 8, ch - 40))
        x, y = i % cols * cw, i // cols * ch
        out.paste(t, (x, y))
        name = p.business[:22] if p.business.isascii() else ""
        cover = "FIRST " if id(p) in first else ""
        draw.text((x, y + ch - 36), f"{i + 1} {name} {cover}{p.score}", fill="black")
        draw.text((x, y + ch - 22), ", ".join(p.notes), fill="red")
    out.save(path, quality=88)


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("photos", nargs="*")
    ap.add_argument("--list", type=Path)
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--fix", action="store_true")
    args = ap.parse_args(argv)
    rows = [("photos", p) for p in args.photos]
    if args.list:
        lines = args.list.read_text(encoding="utf-8-sig").splitlines()
        for n, line in enumerate(lines, 1):
            if line.strip() and "\t" not in line:
                ap.error(f"{args.list} line {n}: no tab between business and photo")
        rows += [tuple(ln.split("\t", 1)) for ln in lines if ln.strip()]
    if not rows:
        ap.error("no photos given")
    photos, failed = [], 0
    for business, source in rows:
        try:
            img = read(source.strip())
        except Exception as exc:  # one bad link must not lose the rest
            print(f"COULD NOT READ {source}: {type(exc).__name__}: {exc}")
            failed += 1
            continue
        photos.append(Photo(business, source.strip(), img, photo_box(img)))
        judge(photos[-1])
    args.out.mkdir(parents=True, exist_ok=True)
    first: set[int] = set()
    by_business: dict[str, list[Photo]] = {}
    for p in photos:
        by_business.setdefault(p.business, []).append(p)
    for business, group in by_business.items():
        _mark_repeats(group)
        best = max(group, key=lambda p: p.score)
        if best.score - group[0].score < CLEARLY_BETTER:
            best = group[0]
        first.add(id(best))
        n = photos.index(best) + 1
        same = best is group[0]
        advice = "keep the first photo" if same else f"photo {n} is a better first"
        print(f"\n{business}: {advice}")
        for p in group:
            size = "x".join(map(str, p.image.crop(p.box).size))
            n = photos.index(p) + 1
            print(
                f"  {n:3}. {p.score:5} {size:>9} {', '.join(p.notes) or 'ok'}  {p.source}"
            )
    if photos:
        sheet(photos, first, args.out / "sheet.jpg")
    if args.fix:
        (args.out / "fixed").mkdir(exist_ok=True)
        sources = {Path(p.source).resolve() for p in photos if "://" not in p.source}
        for i, p in enumerate(photos, 1):
            if not {"bars", "dark"} & set(p.notes):
                continue
            name = re.sub(r"[^\w-]+", "-", p.business)[:40] + f"-{i}.jpg"
            target = args.out / "fixed" / name
            if target.resolve() in sources:
                print(f"NOT WRITTEN {target}: it is one of the photos given")
                failed += 1
                continue
            lighter(p.image.crop(p.box)).save(target, quality=92)
            print("fixed:", target)
            if p.box != (0, 0, *p.image.size):
                print("  same cut on Cloudinary:", crop_text(p))
    print(
        f"\n{len(photos)} read, {failed} could not be read. Look at {args.out}/sheet.jpg"
    )
    return 2 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
