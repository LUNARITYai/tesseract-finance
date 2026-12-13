"""What an uploaded file really is. The client's file name and content type are never trusted."""

from dataclasses import dataclass
from io import BytesIO

from PIL import Image


@dataclass(frozen=True)
class ImageFormat:
    content_type: str
    extension: str


_PNG = ImageFormat("image/png", "png")
_JPEG = ImageFormat("image/jpeg", "jpg")
_WEBP = ImageFormat("image/webp", "webp")
# Keyed by Pillow's names: the accepted formats are these and no others.
_FORMATS = {"PNG": _PNG, "JPEG": _JPEG, "WEBP": _WEBP}


class UnsupportedImageError(Exception):
    pass


class ImageTooLargeError(Exception):
    """More pixels than Pillow's decompression-bomb limit."""


def detect_format(data: bytes) -> ImageFormat:
    try:
        with Image.open(BytesIO(data), formats=tuple(_FORMATS)) as image:
            # Pillow itself only warns until the limit is passed twice over.
            if image.width * image.height > Image.MAX_IMAGE_PIXELS:
                raise ImageTooLargeError
            # A broken WebP can have a sound header: only decoding (the first frame) tells.
            if image.format == "WEBP":
                image.load()
            # Pillow opens a JPEG with extra frames, as some phone cameras write it, as MPO.
            return _FORMATS["JPEG" if image.format == "MPO" else image.format]
    except Image.DecompressionBombError as exc:
        raise ImageTooLargeError from exc
    # OSError covers UnidentifiedImageError; broken headers also raise it bare, or ValueError.
    except (OSError, ValueError) as exc:
        raise UnsupportedImageError from exc
