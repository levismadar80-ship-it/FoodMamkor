"""MEH-4816: scripts/photos/check_photos.py finds a screen capture's bars and
scrollbar, leaves a real photo alone, and never touches the original."""

import importlib.util
import random
import sys
from pathlib import Path

import pytest
from PIL import Image, ImageDraw

SCRIPT = Path(__file__).parents[1] / "scripts/photos/check_photos.py"
spec = importlib.util.spec_from_file_location("check_photos", SCRIPT)
check = importlib.util.module_from_spec(spec)
sys.modules["check_photos"] = check
spec.loader.exec_module(check)


def _photo(w=900, h=700, low=40, high=230, seed=1) -> Image.Image:
    rnd = random.Random(seed)
    small = Image.new("RGB", (w // 20, h // 20))
    small.putdata(
        [
            tuple(rnd.randint(low, high) for _ in range(3))
            for _ in range(small.width * small.height)
        ]
    )
    return small.resize((w, h), Image.Resampling.BICUBIC)


def _with_scrollbar(img: Image.Image) -> Image.Image:
    draw = ImageDraw.Draw(img)
    w, h = img.size
    draw.rectangle((w - 15, 0, w, h), fill="white")
    draw.rectangle((w - 11, 10, w - 4, h // 4), fill=(130, 130, 130))
    return img


def test_side_bars_are_cut():
    page = Image.new("RGB", (1200, 571), (250, 250, 250))
    page.paste(_photo(430, 571), (385, 0))
    left, _, right, _ = check.photo_box(page)
    assert 385 <= left <= 390 and 810 <= right <= 815


def test_dark_page_with_a_scrollbar_is_cut_on_both_sides():
    page = Image.new("RGB", (1200, 571), (44, 42, 38))
    page.paste(_photo(650, 571), (265, 0))
    ImageDraw.Draw(page).rectangle((1189, 12, 1196, 540), fill=(158, 158, 158))
    left, _, right, _ = check.photo_box(page)
    assert 265 <= left <= 270 and 910 <= right <= 915


def test_scrollbar_strip_is_cut():
    left, _, right, _ = check.photo_box(_with_scrollbar(_photo(1200, 571)))
    assert left == 0 and 1180 <= right <= 1185


def test_a_real_photo_is_left_whole():
    assert check.photo_box(_photo()) == (0, 0, 900, 700)


def test_a_product_with_plain_background_on_one_side_is_left_whole():
    img = _photo()
    ImageDraw.Draw(img).rectangle((0, 0, 200, 700), fill=(240, 240, 240))
    assert check.photo_box(img) == (0, 0, 900, 700)


def test_one_flat_colour_is_not_cut_to_nothing():
    assert check.photo_box(Image.new("RGB", (300, 200), "white")) == (0, 0, 300, 200)


def test_only_a_dark_photo_is_made_lighter():
    dark, fine = _photo(low=0, high=90), _photo()
    assert check.lighter(fine) is fine
    mean = lambda im: check.ImageStat.Stat(im.convert("L")).mean[0]  # noqa: E731
    assert mean(dark) + 10 < mean(check.lighter(dark)) < 120


@pytest.mark.parametrize(
    "link",
    [
        "https://res.cloudinary.com/dfzpscjks/image/upload/v1/mehamakor/u/a/b.jpg",
        "https://res.cloudinary.com/dfzpscjks/image/upload/f_auto,q_auto/v1/mehamakor/u/a/b.jpg",
        "https://img.mehamakor.co.il/r43/w320/v1/mehamakor/u/a/b.jpg",
    ],
)
def test_our_links_are_read_from_our_copy(link):
    assert check.OURS.match(link)[1] == "v1/mehamakor/u/a/b.jpg"


def test_run_reports_fixes_copies_and_keeps_the_original(tmp_path, capsys):
    shot, good = tmp_path / "shot.png", tmp_path / "good.png"
    _with_scrollbar(_photo(1200, 571)).save(shot)
    _photo(1200, 900, seed=2).save(good)
    before = shot.read_bytes()
    photos = tmp_path / "photos.tsv"
    photos.write_text(f"farm\t{shot}\nfarm\t{good}\nfarm\t{good}\n", encoding="utf-8")
    out = tmp_path / "out"

    code = check.main(
        ["--list", str(photos), str(tmp_path / "no.png"), "--fix", "--out", str(out)]
    )

    said = capsys.readouterr().out
    assert code == 2 and "COULD NOT READ" in said
    assert "bars, small" in said and "repeat" in said
    assert "photo 2 is a better first" in said
    assert (out / "sheet.jpg").exists()
    fixed = list((out / "fixed").iterdir())
    assert len(fixed) == 1 and Image.open(fixed[0]).width < 1190
    assert shot.read_bytes() == before
