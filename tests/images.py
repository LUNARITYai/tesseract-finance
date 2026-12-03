"""Tiny synthetic images for upload tests."""

from io import BytesIO

from PIL import Image


def image_bytes(image_format: str = "PNG") -> bytes:
    buffer = BytesIO()
    frame = Image.new("RGB", (8, 8), "white")
    if image_format == "MPO":
        frame.save(buffer, "MPO", save_all=True, append_images=[frame.copy()])
    else:
        frame.save(buffer, image_format)
    return buffer.getvalue()
