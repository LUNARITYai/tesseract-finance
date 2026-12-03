import datetime as dt
import uuid
from pathlib import Path

import pytest
from httpx import AsyncClient, Response
from procrastinate.exceptions import ConnectorException
from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from tesseract_finance.deps import get_current_user, get_storage
from tesseract_finance.models import Receipt, User
from tesseract_finance.storage import LocalStorage
from tests.conftest import ClientFactory
from tests.images import image_bytes

URL = "/api/v1/receipts"


async def upload(
    api: AsyncClient, data: bytes, name: str = "photo.png", content_type: str = "image/png"
) -> Response:
    return await api.post(URL, files={"file": (name, data, content_type)})


def stored_files(storage_dir: Path) -> list[str]:
    return sorted(
        str(path.relative_to(storage_dir)) for path in storage_dir.rglob("*") if path.is_file()
    )


async def jobs_for(session: AsyncSession, receipt_id: str) -> int:
    query = text(
        "SELECT count(*) FROM procrastinate_jobs"
        " WHERE task_name = 'process_receipt' AND args->>'receipt_id' = :id"
    )
    return await session.scalar(query, {"id": receipt_id})


async def test_upload_is_accepted_as_pending(api_a: AsyncClient) -> None:
    response = await upload(api_a, image_bytes("PNG"))

    assert response.status_code == 202, response.text
    body = response.json()
    assert body == {"id": str(uuid.UUID(body["id"])), "status": "pending"}


@pytest.mark.parametrize(
    ("image_format", "extension"), [("PNG", "png"), ("JPEG", "jpg"), ("MPO", "jpg")]
)
async def test_upload_stores_the_file_under_user_and_receipt_id(
    api_a: AsyncClient, user_a: User, storage_dir: Path, image_format: str, extension: str
) -> None:
    data = image_bytes(image_format)

    # The client's file name and content type are both wrong, and both ignored.
    response = await upload(api_a, data, name="../../evil.gif", content_type="text/plain")

    assert response.status_code == 202, response.text
    key = f"{user_a.id}/{response.json()['id']}.{extension}"
    assert stored_files(storage_dir) == [key]
    assert (storage_dir / key).read_bytes() == data


async def test_upload_defers_exactly_one_job_for_the_receipt(
    api_a: AsyncClient, session: AsyncSession
) -> None:
    receipt_id = (await upload(api_a, image_bytes())).json()["id"]

    assert await jobs_for(session, receipt_id) == 1


async def make_the_job_queue_refuse_jobs(session: AsyncSession) -> None:
    """A real database failure, inside the transaction that is rolled back after the test."""
    await session.execute(
        text(
            "CREATE FUNCTION refuse_job() RETURNS trigger LANGUAGE plpgsql"
            " AS $$ BEGIN RAISE EXCEPTION 'job refused'; END $$"
        )
    )
    await session.execute(
        text(
            "CREATE TRIGGER refuse_job BEFORE INSERT ON procrastinate_jobs"
            " FOR EACH ROW EXECUTE FUNCTION refuse_job()"
        )
    )
    await session.commit()


async def test_failed_upload_leaves_no_receipt_and_no_file(
    api_a: AsyncClient, session: AsyncSession, storage_dir: Path
) -> None:
    await make_the_job_queue_refuse_jobs(session)

    with pytest.raises(ConnectorException):
        await upload(api_a, image_bytes())

    assert await session.scalar(select(func.count()).select_from(Receipt)) == 0
    assert stored_files(storage_dir) == []


class StorageThatCannotDelete(LocalStorage):
    async def delete(self, key: str) -> None:
        raise PermissionError(key)


async def test_failing_cleanup_does_not_hide_the_upload_error(
    make_client: ClientFactory, session: AsyncSession, user_a: User, storage_dir: Path
) -> None:
    api = await make_client(
        {
            get_current_user: lambda: user_a,
            get_storage: lambda: StorageThatCannotDelete(storage_dir),
        }
    )
    await make_the_job_queue_refuse_jobs(session)

    with pytest.raises(ConnectorException):
        await upload(api, image_bytes())

    assert await session.scalar(select(func.count()).select_from(Receipt)) == 0


async def test_get_a_receipt_that_has_not_been_read(api_a: AsyncClient) -> None:
    receipt_id = (await upload(api_a, image_bytes("JPEG"))).json()["id"]

    response = await api_a.get(f"{URL}/{receipt_id}")

    assert response.status_code == 200, response.text
    body = response.json()
    created_at = body.pop("created_at")
    assert dt.datetime.fromisoformat(created_at).utcoffset() is not None
    assert body.pop("updated_at") == created_at
    assert body == {
        "id": receipt_id,
        "status": "pending",
        "content_type": "image/jpeg",
        "raw_text": None,
        "ocr_metadata": None,
        "error": None,
        "confirmed": False,
        "expense_id": None,
    }


METADATA = {
    "engine": "tesseract",
    "engine_version": "5.3.4",
    "languages": "pol+eng",
    "mean_word_confidence": 87.4,
    "extraction": {"amount": "25.00", "currency": "PLN", "date": "2026-11-23"},
    "extractor_version": 1,
}


async def read_and_confirm(api: AsyncClient, session: AsyncSession) -> tuple[str, str]:
    """A Receipt that has been read and backs an Expense, set up directly in the database."""
    receipt_id = (await upload(api, image_bytes())).json()["id"]
    expense = await api.post("/api/v1/expenses", json={"amount": "25.00", "date": "2026-11-23"})
    expense_id = expense.json()["id"]
    receipt = await session.get_one(Receipt, uuid.UUID(receipt_id))
    receipt.status = "done"
    receipt.raw_text = "SUMA PLN 25,00"
    receipt.ocr_metadata = METADATA
    receipt.expense_id = uuid.UUID(expense_id)
    await session.commit()
    return receipt_id, expense_id


async def test_get_a_read_and_confirmed_receipt(api_a: AsyncClient, session: AsyncSession) -> None:
    receipt_id, expense_id = await read_and_confirm(api_a, session)

    body = (await api_a.get(f"{URL}/{receipt_id}")).json()

    assert body["status"] == "done"
    assert body["raw_text"] == "SUMA PLN 25,00"
    assert body["ocr_metadata"] == METADATA
    assert body["confirmed"] is True
    assert body["expense_id"] == expense_id


async def test_deleting_the_expense_leaves_the_receipt_unconfirmed(
    api_a: AsyncClient, session: AsyncSession
) -> None:
    receipt_id, expense_id = await read_and_confirm(api_a, session)

    assert (await api_a.delete(f"/api/v1/expenses/{expense_id}")).status_code == 204
    # The database cleared the link; the test's session still holds the old one.
    await session.refresh(await session.get_one(Receipt, uuid.UUID(receipt_id)))
    body = (await api_a.get(f"{URL}/{receipt_id}")).json()

    assert body["confirmed"] is False
    assert body["expense_id"] is None


async def test_get_unknown_receipt_is_404(api_a: AsyncClient) -> None:
    response = await api_a.get(f"{URL}/{uuid.uuid4()}")

    assert response.status_code == 404
    assert response.json() == {"detail": "Receipt not found", "code": "not_found"}


async def test_user_b_cannot_get_user_a_receipt(api_a: AsyncClient, api_b: AsyncClient) -> None:
    receipt_id = (await upload(api_a, image_bytes())).json()["id"]

    response = await api_b.get(f"{URL}/{receipt_id}")

    assert response.status_code == 404
    assert response.json() == {"detail": "Receipt not found", "code": "not_found"}


async def test_upload_of_something_else_than_an_image_is_415(
    api_a: AsyncClient, storage_dir: Path
) -> None:
    response = await upload(api_a, b"not an image")

    assert response.status_code == 415
    assert response.json()["code"] == "unsupported_media_type"
    assert stored_files(storage_dir) == []
