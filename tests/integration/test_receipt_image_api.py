import uuid
from pathlib import Path

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from tesseract_finance.models import ReceiptStatus, User
from tesseract_finance.storage import LocalStorage
from tests.images import image_bytes
from tests.receipts import URL, add_receipt, stored_files, upload


@pytest.mark.parametrize(
    ("image_format", "content_type"),
    [("PNG", "image/png"), ("JPEG", "image/jpeg"), ("WEBP", "image/webp")],
)
async def test_image_is_the_uploaded_bytes(
    api_a: AsyncClient, image_format: str, content_type: str
) -> None:
    data = image_bytes(image_format)
    receipt_id = (await upload(api_a, data)).json()["id"]

    response = await api_a.get(f"{URL}/{receipt_id}/image")

    assert response.status_code == 200, response.text
    assert response.content == data
    assert response.headers["content-type"] == content_type
    assert response.headers["content-disposition"] == "inline"
    assert response.headers["x-content-type-options"] == "nosniff"
    assert response.headers["cache-control"] == "private"


@pytest.mark.parametrize("status", list(ReceiptStatus))
async def test_image_is_served_in_any_status(
    api_a: AsyncClient,
    session: AsyncSession,
    storage: LocalStorage,
    user_a: User,
    status: ReceiptStatus,
) -> None:
    receipt = await add_receipt(session, storage, user_a, image_bytes())
    receipt.status = status
    await session.commit()

    response = await api_a.get(f"{URL}/{receipt.id}/image")

    assert response.status_code == 200, response.text
    assert response.content == image_bytes()


async def assert_receipt_not_found(api: AsyncClient, receipt_id: str) -> None:
    response = await api.get(f"{URL}/{receipt_id}/image")

    assert response.status_code == 404
    assert response.json() == {"detail": "Receipt not found", "code": "not_found"}


async def test_image_of_an_unknown_receipt_is_404(api_a: AsyncClient) -> None:
    await assert_receipt_not_found(api_a, str(uuid.uuid4()))


async def test_user_b_cannot_fetch_user_a_image(api_a: AsyncClient, api_b: AsyncClient) -> None:
    receipt_id = (await upload(api_a, image_bytes())).json()["id"]

    await assert_receipt_not_found(api_b, receipt_id)


async def test_image_of_a_deleted_receipt_is_404(api_a: AsyncClient) -> None:
    receipt_id = (await upload(api_a, image_bytes())).json()["id"]
    assert (await api_a.delete(f"{URL}/{receipt_id}")).status_code == 204

    await assert_receipt_not_found(api_a, receipt_id)


async def test_image_is_404_when_the_stored_file_is_missing(
    api_a: AsyncClient, storage_dir: Path
) -> None:
    receipt_id = (await upload(api_a, image_bytes())).json()["id"]
    [key] = stored_files(storage_dir)
    (storage_dir / key).unlink()

    await assert_receipt_not_found(api_a, receipt_id)
