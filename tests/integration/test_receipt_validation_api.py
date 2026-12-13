"""Uploads that are rejected before anything is stored."""

from collections.abc import AsyncIterator, Callable, Iterator
from pathlib import Path

import pytest
from httpx import AsyncClient, Response
from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from tesseract_finance.config import get_settings
from tesseract_finance.models import Receipt
from tests.images import (
    image_bytes,
    png_claiming_size,
    png_with_oversized_text,
    webp_claiming_size,
    webp_with_broken_pixels,
)
from tests.receipts import URL, stored_files, upload

MB = 1024 * 1024


@pytest.fixture
def one_mb_limit(monkeypatch: pytest.MonkeyPatch) -> Iterator[None]:
    monkeypatch.setenv("MAX_UPLOAD_MB", "1")
    get_settings.cache_clear()
    yield
    get_settings.cache_clear()


def png_of_size(size: int) -> bytes:
    """A valid PNG padded to ``size`` bytes; readers ignore what follows the image."""
    data = image_bytes("PNG")
    return data + bytes(size - len(data))


async def assert_rejected(
    response: Response, status: int, code: str, session: AsyncSession, storage_dir: Path
) -> None:
    """The standard error shape, and no Receipt row, job or file left behind."""
    assert response.status_code == status, response.text
    body = response.json()
    assert set(body) == {"detail", "code"}
    assert body["code"] == code
    assert await session.scalar(select(func.count()).select_from(Receipt)) == 0
    jobs = text("SELECT count(*) FROM procrastinate_jobs WHERE task_name = 'process_receipt'")
    assert await session.scalar(jobs) == 0
    assert stored_files(storage_dir) == []


@pytest.mark.usefixtures("one_mb_limit")
async def test_a_file_of_exactly_the_limit_is_accepted(api_a: AsyncClient) -> None:
    response = await upload(api_a, png_of_size(MB))

    assert response.status_code == 202, response.text


@pytest.mark.usefixtures("one_mb_limit")
async def test_a_file_one_byte_over_the_limit_is_413(
    api_a: AsyncClient, session: AsyncSession, storage_dir: Path
) -> None:
    response = await upload(api_a, png_of_size(MB + 1))

    await assert_rejected(response, 413, "request_entity_too_large", session, storage_dir)


class HugeBody:
    """A multipart body sent in pieces, counting the bytes the server takes."""

    BOUNDARY = "boundary"
    PIECE = 64 * 1024

    def __init__(self, size: int) -> None:
        self.size = size
        self.taken = 0

    async def __aiter__(self) -> AsyncIterator[bytes]:
        yield (
            f"--{self.BOUNDARY}\r\n"
            'Content-Disposition: form-data; name="file"; filename="photo.png"\r\n\r\n'
        ).encode()
        while self.taken < self.size:
            self.taken += self.PIECE
            yield bytes(self.PIECE)
        yield f"\r\n--{self.BOUNDARY}--\r\n".encode()


@pytest.mark.usefixtures("one_mb_limit")
@pytest.mark.parametrize("declare_length", [False, True])
async def test_a_huge_upload_is_413_without_reading_it_all(
    api_a: AsyncClient, session: AsyncSession, storage_dir: Path, declare_length: bool
) -> None:
    body = HugeBody(50 * MB)
    headers = {"Content-Type": f"multipart/form-data; boundary={body.BOUNDARY}"}
    if declare_length:
        headers["Content-Length"] = str(50 * MB)

    response = await api_a.post(URL, content=body, headers=headers)

    await assert_rejected(response, 413, "request_entity_too_large", session, storage_dir)
    assert body.taken < 2 * MB


@pytest.mark.parametrize(
    "data",
    [
        pytest.param(image_bytes("GIF"), id="gif"),
        pytest.param(b"\0\0\0\x18ftypheic\0\0\0\0mif1heic", id="heic"),
        pytest.param(b"just some text", id="text"),
        pytest.param(b"", id="empty"),
        pytest.param(image_bytes("PNG")[:20], id="png-cut-in-its-header"),
        pytest.param(image_bytes("JPEG")[:30], id="jpeg-cut-in-its-header"),
        pytest.param(png_with_oversized_text(), id="png-with-oversized-text"),
        pytest.param(image_bytes("WEBP")[:20], id="webp-cut-in-its-header"),
        pytest.param(image_bytes("WEBP")[:-1], id="webp-cut-short"),
        pytest.param(webp_with_broken_pixels(), id="webp-with-broken-pixels"),
    ],
)
async def test_anything_but_a_png_jpeg_or_webp_image_is_415_whatever_the_client_claims(
    api_a: AsyncClient, session: AsyncSession, storage_dir: Path, data: bytes
) -> None:
    response = await upload(api_a, data, name="photo.jpg", content_type="image/jpeg")

    await assert_rejected(response, 415, "unsupported_media_type", session, storage_dir)
    assert response.json()["detail"] == "Only PNG, JPEG and WebP images are accepted"


@pytest.mark.parametrize("claiming_size", [png_claiming_size, webp_claiming_size])
@pytest.mark.parametrize(
    ("width", "height"),
    [
        # Over the limit Pillow only warns; over twice the limit it raises by itself.
        pytest.param(10_000, 10_000, id="100-megapixels"),
        pytest.param(16_000, 12_000, id="192-megapixels"),
    ],
)
@pytest.mark.filterwarnings("ignore::PIL.Image.DecompressionBombWarning")
async def test_too_many_pixels_is_400_image_too_large(
    api_a: AsyncClient,
    session: AsyncSession,
    storage_dir: Path,
    claiming_size: Callable[[int, int], bytes],
    width: int,
    height: int,
) -> None:
    response = await upload(api_a, claiming_size(width, height))

    await assert_rejected(response, 400, "image_too_large", session, storage_dir)
