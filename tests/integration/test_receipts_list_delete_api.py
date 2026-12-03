import datetime as dt
import uuid
from pathlib import Path

import pytest
from httpx import AsyncClient
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncSession

from tesseract_finance.deps import get_current_user, get_storage
from tesseract_finance.models import Receipt, ReceiptStatus, User
from tesseract_finance.storage import LocalStorage
from tests.conftest import ClientFactory
from tests.images import image_bytes

URL = "/api/v1/receipts"


async def add_receipt(
    session: AsyncSession,
    user: User,
    *,
    day: int = 1,
    status: str = "pending",
    expense_id: str | None = None,
) -> str:
    """Written directly: uploads in one test transaction all share the same ``created_at``."""
    receipt_id = uuid.uuid4()
    session.add(
        Receipt(
            id=receipt_id,
            user_id=user.id,
            file_path=f"{user.id}/{receipt_id}.png",
            content_type="image/png",
            status=status,
            expense_id=None if expense_id is None else uuid.UUID(expense_id),
            created_at=dt.datetime(2026, 11, day, tzinfo=dt.UTC),
        )
    )
    await session.commit()
    return str(receipt_id)


async def test_list_is_paginated_newest_upload_first(
    api_a: AsyncClient, session: AsyncSession, user_a: User
) -> None:
    middle = await add_receipt(session, user_a, day=2)
    newest = await add_receipt(session, user_a, day=3)
    oldest = await add_receipt(session, user_a, day=1)

    body = (await api_a.get(URL)).json()

    assert [item["id"] for item in body["items"]] == [newest, middle, oldest]
    assert (body["total"], body["limit"], body["offset"]) == (3, 20, 0)
    assert body["items"][0] == (await api_a.get(f"{URL}/{newest}")).json()
    page = (await api_a.get(URL, params={"limit": 1, "offset": 1})).json()
    assert [item["id"] for item in page["items"]] == [middle]
    assert (page["total"], page["limit"], page["offset"]) == (3, 1, 1)


async def create_expense(api: AsyncClient) -> str:
    response = await api.post("/api/v1/expenses", json={"amount": "25.00", "date": "2026-11-23"})
    assert response.status_code == 201, response.text
    return response.json()["id"]


@pytest.mark.parametrize(
    ("params", "expected"),
    [
        ({"status": "done"}, ["done_confirmed", "done_open"]),
        ({"confirmed": "true"}, ["failed_confirmed", "done_confirmed"]),
        ({"confirmed": "false"}, ["pending", "done_open"]),
        ({"status": "done", "confirmed": "true"}, ["done_confirmed"]),
        ({"status": "done", "confirmed": "false"}, ["done_open"]),
        ({"status": "processing"}, []),
    ],
)
async def test_list_filters_by_status_and_confirmed(
    api_a: AsyncClient,
    session: AsyncSession,
    user_a: User,
    params: dict[str, str],
    expected: list[str],
) -> None:
    ids = {
        "done_open": await add_receipt(session, user_a, day=1, status="done"),
        "done_confirmed": await add_receipt(
            session, user_a, day=2, status="done", expense_id=await create_expense(api_a)
        ),
        "pending": await add_receipt(session, user_a, day=3),
        "failed_confirmed": await add_receipt(
            session, user_a, day=4, status="failed", expense_id=await create_expense(api_a)
        ),
    }

    body = (await api_a.get(URL, params=params)).json()
    first_page = (await api_a.get(URL, params={**params, "limit": 1})).json()

    assert [item["id"] for item in body["items"]] == [ids[name] for name in expected]
    assert body["total"] == first_page["total"] == len(expected)


async def test_list_rejects_an_unknown_status(api_a: AsyncClient) -> None:
    response = await api_a.get(URL, params={"status": "confirmed"})

    assert response.status_code == 422


async def test_list_never_shows_another_users_receipts(
    api_a: AsyncClient, api_b: AsyncClient, session: AsyncSession, user_a: User, user_b: User
) -> None:
    receipt_a = await add_receipt(session, user_a)
    receipt_b = await add_receipt(session, user_b)

    for api, own in ((api_a, receipt_a), (api_b, receipt_b)):
        for params in ({}, {"status": "pending"}, {"confirmed": "false"}):
            body = (await api.get(URL, params=params)).json()
            assert [item["id"] for item in body["items"]] == [own]
            assert body["total"] == 1


async def upload(api: AsyncClient) -> str:
    response = await api.post(URL, files={"file": ("photo.png", image_bytes(), "image/png")})
    assert response.status_code == 202, response.text
    return response.json()["id"]


def stored_files(storage_dir: Path) -> list[Path]:
    return [path for path in storage_dir.rglob("*") if path.is_file()]


@pytest.mark.parametrize("status", list(ReceiptStatus))
async def test_delete_a_receipt_in_any_status(
    api_a: AsyncClient, session: AsyncSession, storage_dir: Path, status: ReceiptStatus
) -> None:
    receipt_id = await upload(api_a)
    (await session.get_one(Receipt, uuid.UUID(receipt_id))).status = status
    await session.commit()

    response = await api_a.delete(f"{URL}/{receipt_id}")

    assert response.status_code == 204, response.text
    assert response.content == b""
    assert (await api_a.get(f"{URL}/{receipt_id}")).status_code == 404
    assert stored_files(storage_dir) == []


class StorageThatCannotDelete(LocalStorage):
    async def delete(self, key: str) -> None:
        raise PermissionError(key)


async def test_a_failing_file_delete_is_logged_and_ignored(
    make_client: ClientFactory,
    user_a: User,
    storage_dir: Path,
    caplog: pytest.LogCaptureFixture,
) -> None:
    api = await make_client(
        {
            get_current_user: lambda: user_a,
            get_storage: lambda: StorageThatCannotDelete(storage_dir),
        }
    )
    receipt_id = await upload(api)

    response = await api.delete(f"{URL}/{receipt_id}")

    assert response.status_code == 204, response.text
    assert (await api.get(f"{URL}/{receipt_id}")).status_code == 404
    assert f"{receipt_id}.png" in caplog.text


async def test_the_file_survives_when_the_row_cannot_be_deleted(
    api_a: AsyncClient, session: AsyncSession, storage_dir: Path
) -> None:
    receipt_id = await upload(api_a)
    # A real database failure, inside the transaction that is rolled back after the test.
    await session.execute(
        text(
            "CREATE FUNCTION refuse_delete() RETURNS trigger LANGUAGE plpgsql"
            " AS $$ BEGIN RAISE EXCEPTION 'delete refused'; END $$"
        )
    )
    await session.execute(
        text(
            "CREATE TRIGGER refuse_delete BEFORE DELETE ON receipts"
            " FOR EACH ROW EXECUTE FUNCTION refuse_delete()"
        )
    )
    await session.commit()

    with pytest.raises(DBAPIError, match="delete refused"):
        await api_a.delete(f"{URL}/{receipt_id}")

    assert len(stored_files(storage_dir)) == 1


async def test_deleting_a_confirmed_receipt_keeps_its_expense(
    api_a: AsyncClient, session: AsyncSession, user_a: User
) -> None:
    expense_id = await create_expense(api_a)
    receipt_id = await add_receipt(session, user_a, status="done", expense_id=expense_id)
    before = (await api_a.get(f"/api/v1/expenses/{expense_id}")).json()

    assert (await api_a.delete(f"{URL}/{receipt_id}")).status_code == 204

    after = await api_a.get(f"/api/v1/expenses/{expense_id}")
    assert after.status_code == 200
    assert before["receipt_id"] == receipt_id
    assert after.json() == {**before, "receipt_id": None, "updated_at": after.json()["updated_at"]}


async def test_delete_unknown_receipt_is_404(api_a: AsyncClient) -> None:
    response = await api_a.delete(f"{URL}/{uuid.uuid4()}")

    assert response.status_code == 404
    assert response.json() == {"detail": "Receipt not found", "code": "not_found"}


async def test_user_b_cannot_delete_user_a_receipt(
    api_a: AsyncClient, api_b: AsyncClient, storage_dir: Path
) -> None:
    receipt_id = await upload(api_a)

    response = await api_b.delete(f"{URL}/{receipt_id}")

    assert response.status_code == 404
    assert response.json() == {"detail": "Receipt not found", "code": "not_found"}
    assert (await api_a.get(f"{URL}/{receipt_id}")).status_code == 200
    assert len(stored_files(storage_dir)) == 1
