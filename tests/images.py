"""Tiny synthetic images for upload tests."""

import struct
import zlib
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


def _png_chunk(kind: bytes, body: bytes) -> bytes:
    return struct.pack(">I", len(body)) + kind + body + struct.pack(">I", zlib.crc32(kind + body))


def png_claiming_size(width: int, height: int) -> bytes:
    """A tiny PNG whose header declares ``width`` by ``height`` pixels."""
    data = image_bytes("PNG")
    # The signature is 8 bytes and the IHDR chunk, which starts with the size, is 25.
    header = struct.pack(">II", width, height) + data[24:29]
    return data[:8] + _png_chunk(b"IHDR", header) + data[33:]


def png_with_oversized_text() -> bytes:
    """A PNG with a compressed text chunk that unpacks to more than Pillow will hold."""
    data = image_bytes("PNG")
    text = _png_chunk(b"zTXt", b"comment\0\0" + zlib.compress(bytes(2 * 1024 * 1024)))
    return data[:33] + text + data[33:]
