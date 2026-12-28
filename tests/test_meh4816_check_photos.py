"""MEH-4816: scripts/photos/check_photos.py finds a screen capture's bars and
scrollbar, leaves a real photo alone, and never touches the original."""

import importlib.util
import io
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
        "https://res.cloudinary.com/dfzpscjks/image/upload/c_fill,w_9/f_auto/v1/mehamakor/u/a/b.jpg",
        "http://res.cloudinary.com/dfzpscjks/image/upload/v1/mehamakor/u/a/b.jpg",
        "https://img.mehamakor.co.il/4x3/w320/v1/mehamakor/u/a/b.jpg",
    ],
)
def test_our_links_are_read_from_our_copy(link):
    ours = "https://img.mehamakor.co.il/o/w1200/v1/mehamakor/u/a/b.jpg"
    assert check.link_to_read(link) == ours


@pytest.mark.parametrize(
    "link",
    ["http://example.com/a.jpg", "https://res.cloudinary.com/dfzpscjks/odd/a.jpg"],
)
def test_other_links_are_refused(link):
    with pytest.raises(ValueError):
        check.link_to_read(link)


def test_a_link_is_asked_for_with_our_own_user_agent(monkeypatch):
    asked = []

    def urlopen(request, timeout):
        asked.append(request)
        buf = io.BytesIO()
        _photo().save(buf, "JPEG")
        return io.BytesIO(buf.getvalue())

    monkeypatch.setattr(check.urllib.request, "urlopen", urlopen)
    assert check.read("https://example.com/a.jpg").size == (900, 700)
    assert "python" not in asked[0].get_header("User-agent").lower()


def test_a_product_centred_on_white_is_left_whole():
    img = Image.new("RGB", (1200, 1200), "white")
    ImageDraw.Draw(img).ellipse((250, 300, 750, 900), fill=(150, 40, 40))
    assert check.photo_box(img) == (0, 0, 1200, 1200)


def test_a_plain_wall_at_one_edge_is_left_whole():
    img = _photo(1200, 800)
    ImageDraw.Draw(img).rectangle((1180, 0, 1200, 800), fill=(250, 250, 250))
    assert check.photo_box(img) == (0, 0, 1200, 800)


def test_a_16_bit_photo_keeps_its_grey(tmp_path):
    Image.new("I;16", (60, 60), 119 * 256).save(tmp_path / "a.png")
    assert check.read(str(tmp_path / "a.png")).getpixel((5, 5)) == (119, 119, 119)


def test_a_line_with_no_tab_is_an_error_and_a_long_hebrew_name_is_not(tmp_path):
    photo, out = tmp_path / "a.png", tmp_path / "out"
    _with_scrollbar(_photo(1200, 571)).save(photo)
    rows = tmp_path / "rows.tsv"
    rows.write_text(f"farm {photo}\n", encoding="utf-8")
    with pytest.raises(SystemExit):
        check.main(["--list", str(rows), "--out", str(out)])
    rows.write_text(f"{'משק ' * 60}\t{photo}\n", encoding="utf-8-sig")
    assert check.main(["--list", str(rows), "--fix", "--out", str(out)]) == 0
    fixed = next((out / "fixed").iterdir())
    before = fixed.read_bytes()
    # The fixed copy given back as input, into the same folder.
    check.main([str(fixed), "--fix", "--out", str(out)])
    assert fixed.read_bytes() == before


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


def test_crop_text_is_the_cut_and_scales_our_own_larger_originals_first():
    photo = check.Photo(
        "b", "https://shop.example/a.jpg", Image.new("RGB", (100, 80)), (10, 0, 90, 80)
    )
    assert check.crop_text(photo) == "c_crop,x_10,y_0,w_80,h_80/q_95"
    photo.source = "https://img.mehamakor.co.il/o/w1200/v1/mehamakor/a.jpg"
    assert check.crop_text(photo) == "c_limit,w_1200/c_crop,x_10,y_0,w_80,h_80/q_95"
