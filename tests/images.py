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


def webp_with_broken_pixels() -> bytes:
    """A WebP cut short whose chunk sizes were rewritten to match: the header reads fine and
    only decoding the pixels fails.
    """
    buffer = BytesIO()
    Image.effect_noise((64, 64), 50).save(buffer, "WEBP")
    data = buffer.getvalue()
    cut = data[: len(data) // 4 * 2]  # half of it, in an even number of bytes
    # "RIFF", its size, "WEBP", then the one chunk: its name, its size and the pixels.
    riff, chunk = struct.pack("<I", len(cut) - 8), struct.pack("<I", len(cut) - 20)
    return cut[:4] + riff + cut[8:16] + chunk + cut[20:]


def webp_claiming_size(width: int, height: int) -> bytes:
    """A tiny lossless WebP whose header declares ``width`` by ``height`` pixels, each at most
    16384.
    """
    buffer = BytesIO()
    Image.new("RGB", (8, 8), "white").save(buffer, "WEBP", lossless=True)
    data = buffer.getvalue()
    # 20 bytes of container, a signature byte, then both sizes, less one, in 14 bits each.
    bits = (width - 1) | (height - 1) << 14
    return data[:21] + struct.pack("<I", bits) + data[25:]


def animated_webp() -> bytes:
    buffer = BytesIO()
    first, second = (Image.new("RGB", (8, 8), colour) for colour in ("white", "black"))
    first.save(buffer, "WEBP", save_all=True, append_images=[second])
    return buffer.getvalue()
