"""What an uploaded file really is. The client's file name and content type are never trusted."""

from dataclasses import dataclass
from io import BytesIO

from PIL import Image, UnidentifiedImageError


@dataclass(frozen=True)
class ImageFormat:
    content_type: str
    extension: str


_PNG = ImageFormat("image/png", "png")
_JPEG = ImageFormat("image/jpeg", "jpg")
# Pillow calls a JPEG with extra frames, as some phone cameras write it, MPO.
_FORMATS = {"PNG": _PNG, "JPEG": _JPEG, "MPO": _JPEG}


class UnsupportedImageError(Exception):
    pass


def detect_format(data: bytes) -> ImageFormat:
    try:
        with Image.open(BytesIO(data), formats=("PNG", "JPEG")) as image:
            return _FORMATS[image.format]
    except UnidentifiedImageError as exc:
        raise UnsupportedImageError from exc
