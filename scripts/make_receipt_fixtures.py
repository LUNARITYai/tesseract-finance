"""Renders the synthetic Receipt photos in ``tests/fixtures/receipts``. Everything on them is
made up; no real receipt photo belongs in this repository.

    uv run python scripts/make_receipt_fixtures.py

The font is DejaVu Sans Mono 2.37 (see ``tests/fixtures/fonts/LICENSE-DejaVu.txt``), which has
the Polish letters.
"""

from pathlib import Path

from PIL import ExifTags, Image, ImageDraw, ImageFont

FIXTURES = Path(__file__).resolve().parent.parent / "tests" / "fixtures"
FONT = FIXTURES / "fonts" / "DejaVuSansMono.ttf"

ENGLISH = [
    "CORNER SHOP",
    "12 Example Street",
    "Date: 2026-11-23",
    "",
    "Coffee            4.50",
    "Bread             3.20",
    "",
    "TOTAL USD         7.70",
    "CASH             10.00",
]
POLISH = [
    "SKLEP SPOŻYWCZY",
    "ul. Przykładowa 5, Łódź",
    "23-11-2026",
    "",
    "Chleb żytni       4,50",
    "Masło             8,49",
    "",
    "DO ZAPŁATY PLN 12,99",
    "Gotówka          20,00",
]


def render(lines: list[str]) -> Image.Image:
    """Small on purpose, like a thumbnail-sized upload, so that reading it needs upscaling."""
    font = ImageFont.truetype(FONT, 18)
    image = Image.new("RGB", (320, 60 + 30 * len(lines)), "white")
    draw = ImageDraw.Draw(image)
    for number, line in enumerate(lines):
        draw.text((30, 30 + 30 * number), line, fill="black", font=font)
    return image


def main() -> None:
    receipts = FIXTURES / "receipts"
    receipts.mkdir(parents=True, exist_ok=True)
    render(ENGLISH).save(receipts / "english.png")
    render(POLISH).save(receipts / "polish.png")
    render(ENGLISH).save(receipts / "english.webp", quality=95)

    # As a phone held sideways stores it: the pixels lie on their side and EXIF orientation 6
    # says to turn them 90 degrees clockwise.
    exif = Image.Exif()
    exif[ExifTags.Base.Orientation] = 6
    sideways = render(ENGLISH).transpose(Image.Transpose.ROTATE_90)
    sideways.save(receipts / "english_sideways.jpg", quality=95, exif=exif)
    sideways.save(receipts / "english_sideways.webp", quality=95, exif=exif)


if __name__ == "__main__":
    main()
