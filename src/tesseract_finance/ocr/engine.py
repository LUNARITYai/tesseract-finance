"""What reads the text off a Receipt's photo."""

from dataclasses import dataclass
from io import BytesIO
from math import sqrt
from typing import Protocol

import pytesseract
from PIL import Image, ImageOps

LANGUAGES = "pol+eng"
TIMEOUT_SECONDS = 60
# An image whose shorter side is below this is enlarged towards it: Tesseract needs letters some
# tens of pixels tall. The two limits keep a very narrow image from exploding.
MIN_SIDE = 1000
MAX_UPSCALE = 4.0
MAX_UPSCALED_PIXELS = 20_000_000


@dataclass(frozen=True)
class OcrReading:
    text: str
    # As the engine reports them, 0-100. -1 marks a box that is not a word.
    word_confidences: list[float]


class UndecodableImageError(Exception):
    """The photo is broken: reading it again cannot help."""


class OcrEngine(Protocol):
    name: str
    languages: str

    def version(self) -> str: ...

    def read(self, image: bytes) -> OcrReading:
        """Blocking and CPU-bound: call it in a thread. Raises ``UndecodableImageError`` for a
        broken photo; anything else it raises may pass on a later try.
        """
        ...


class TesseractEngine:
    name = "tesseract"
    languages = LANGUAGES

    def version(self) -> str:
        return str(pytesseract.get_tesseract_version())

    def read(self, image: bytes) -> OcrReading:
        prepared = _decode(image)
        # One run for both outputs: the plain text and a table with a confidence per box.
        text, table = pytesseract.run_and_get_multiple_output(
            prepared, extensions=["txt", "tsv"], lang=self.languages, timeout=TIMEOUT_SECONDS
        )
        return OcrReading(
            text=text.replace("\f", ""),  # Tesseract ends every page with a form feed
            word_confidences=_confidences(table),
        )


def _decode(image: bytes) -> Image.Image:
    # Only decoding is inside the try: a missing or failing Tesseract raises OSError and
    # RuntimeError too, and must stay retryable.
    try:
        with Image.open(BytesIO(image)) as photo:
            photo.load()
            return _preprocess(photo)
    # OSError covers UnidentifiedImageError and truncation; broken chunks raise the others.
    except (OSError, ValueError, SyntaxError, Image.DecompressionBombError) as exc:
        raise UndecodableImageError(str(exc)) from exc


def _preprocess(photo: Image.Image) -> Image.Image:
    # Orientation first: a phone stores a sideways photo and says so only in EXIF.
    image = _on_white(ImageOps.exif_transpose(photo)).convert("L")
    width, height = image.size
    scale = min(
        MIN_SIDE / min(width, height), MAX_UPSCALE, sqrt(MAX_UPSCALED_PIXELS / (width * height))
    )
    if scale > 1:
        size = (round(width * scale), round(height * scale))
        image = image.resize(size, Image.Resampling.LANCZOS)
    return ImageOps.autocontrast(image)


def _on_white(image: Image.Image) -> Image.Image:
    # Grayscale just drops transparency, and see-through pixels are often black underneath,
    # like the letters.
    if not image.has_transparency_data:
        return image
    paper = Image.new("RGBA", image.size, "white")
    return Image.alpha_composite(paper, image.convert("RGBA"))


def _confidences(table: str) -> list[float]:
    header, *rows = table.splitlines()
    column = header.split("\t").index("conf")
    return [float(row.split("\t")[column]) for row in rows]
