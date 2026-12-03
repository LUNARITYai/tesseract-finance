import asyncio
import uuid
from collections.abc import AsyncIterator

import pytest
from httpx import AsyncClient, Response
from sqlalchemy import delete, func, select, text
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from tesseract_finance.db import get_session
from tesseract_finance.deps import get_current_user
from tesseract_finance.models import Expense, Receipt, User
from tests.conftest import ClientFactory, add_user

EXPENSES = "/api/v1/expenses"
EXTRACTION = {"amount": "25.00", "currency": "EUR", "date": "2026-11-23"}


async def add_receipt(
    session: AsyncSession,
    user: User,
    status: str = "done",
    extraction: dict | None = EXTRACTION,
) -> Receipt:
    """A Receipt as the worker would leave it, without running one. ``extraction=None`` means
    nothing was read, as on a ``failed`` Receipt.
    """
    receipt_id = uuid.uuid4()
    metadata = None
    if extraction is not None:
        metadata = {
            "engine": "tesseract",
            "engine_version": "5.3.4",
            "languages": "pol+eng",
            "mean_word_confidence": 87.4,
            "extraction": extraction,
            "extractor_version": 1,
        }
    receipt = Receipt(
        id=receipt_id,
        user_id=user.id,
        file_path=f"{user.id}/{receipt_id}.png",
        content_type="image/png",
        status=status,
        ocr_metadata=metadata,
    )
    session.add(receipt)
    await session.commit()
    return receipt


async def confirm(api: AsyncClient, receipt: Receipt, body: dict | None = None) -> Response:
    return await api.post(f"/api/v1/receipts/{receipt.id}/confirm", json=body)


async def test_confirm_with_an_empty_body_turns_the_extraction_into_an_expense(
    api_a: AsyncClient, session: AsyncSession, user_a: User
) -> None:
    receipt = await add_receipt(session, user_a)

    response = await confirm(api_a, receipt, {})

    assert response.status_code == 201, response.text
    expense = response.json()
    assert expense["amount"] == "25.00"
    assert expense["currency"] == "EUR"
    assert expense["date"] == "2026-11-23"
    assert expense["is_planned"] is False
    assert expense["receipt_id"] == str(receipt.id)
    body = (await api_a.get(f"/api/v1/receipts/{receipt.id}")).json()
    assert body["confirmed"] is True
    assert body["expense_id"] == expense["id"]


async def confirmed_expense(api: AsyncClient, receipt: Receipt) -> dict:
    response = await confirm(api, receipt, {})
    assert response.status_code == 201, response.text
    return response.json()


async def test_get_list_and_patch_show_the_backing_receipt(
    api_a: AsyncClient, session: AsyncSession, user_a: User
) -> None:
    receipt = await add_receipt(session, user_a)
    url = f"{EXPENSES}/{(await confirmed_expense(api_a, receipt))['id']}"

    fetched = (await api_a.get(url)).json()
    listed = (await api_a.get(EXPENSES)).json()["items"]
    patched = (await api_a.patch(url, json={"description": "Plectrums"})).json()

    assert fetched["receipt_id"] == str(receipt.id)
    assert [item["receipt_id"] for item in listed] == [str(receipt.id)]
    assert patched["receipt_id"] == str(receipt.id)


async def test_an_expense_without_a_receipt_has_a_null_receipt_id(api_a: AsyncClient) -> None:
    created = await api_a.post(EXPENSES, json={"amount": "1.00", "date": "2026-11-23"})
    url = f"{EXPENSES}/{created.json()['id']}"

    fetched = (await api_a.get(url)).json()
    listed = (await api_a.get(EXPENSES)).json()["items"]
    patched = (await api_a.patch(url, json={"description": "Plectrums"})).json()

    bodies = [created.json(), fetched, *listed, patched]
    assert [body["receipt_id"] for body in bodies] == [None] * 4


async def test_deleting_the_expense_makes_the_receipt_confirmable_again(
    api_a: AsyncClient, session: AsyncSession, user_a: User
) -> None:
    receipt = await add_receipt(session, user_a)
    first = await confirmed_expense(api_a, receipt)
    assert (await api_a.delete(f"{EXPENSES}/{first['id']}")).status_code == 204
    # The database cleared the link; the test's session still holds the old one.
    await session.refresh(receipt)

    unconfirmed = (await api_a.get(f"/api/v1/receipts/{receipt.id}")).json()
    second = await confirmed_expense(api_a, receipt)

    assert unconfirmed["confirmed"] is False
    assert unconfirmed["expense_id"] is None
    assert second["id"] != first["id"]
    assert second["receipt_id"] == str(receipt.id)


async def test_confirm_takes_every_field_from_the_body(
    api_a: AsyncClient, session: AsyncSession, user_a: User
) -> None:
    receipt = await add_receipt(session, user_a)
    category = (await api_a.post("/api/v1/categories", json={"name": "Music shop"})).json()
    tag = (await api_a.post("/api/v1/tags", json={"name": "gig"})).json()
    sent = {
        "amount": "30.50",
        "currency": "usd",
        "date": "2026-11-20",
        "description": "Plectrums",
        "source_url": "https://example.com/order",
        "category_id": category["id"],
    }

    response = await confirm(api_a, receipt, {**sent, "tag_ids": [tag["id"]]})

    assert response.status_code == 201, response.text
    expense = response.json()
    assert {name: expense[name] for name in sent} == {**sent, "currency": "USD"}
    assert [item["id"] for item in expense["tags"]] == [tag["id"]]


async def test_an_explicit_null_counts_as_missing(
    api_a: AsyncClient, session: AsyncSession, user_a: User
) -> None:
    receipt = await add_receipt(session, user_a)

    response = await confirm(api_a, receipt, {"amount": None, "currency": None, "date": None})

    assert response.status_code == 201, response.text
    expense = response.json()
    assert {name: expense[name] for name in EXTRACTION} == EXTRACTION


async def test_confirm_needs_no_body_at_all(
    api_a: AsyncClient, session: AsyncSession, user_a: User
) -> None:
    receipt = await add_receipt(session, user_a)

    response = await confirm(api_a, receipt)

    assert response.status_code == 201, response.text


async def test_currency_defaults_to_pln(
    api_a: AsyncClient, session: AsyncSession, user_a: User
) -> None:
    receipt = await add_receipt(session, user_a, extraction={**EXTRACTION, "currency": None})

    response = await confirm(api_a, receipt, {})

    assert response.status_code == 201, response.text
    assert response.json()["currency"] == "PLN"


async def test_a_failed_receipt_is_confirmed_by_typing_amount_and_date(
    api_a: AsyncClient, session: AsyncSession, user_a: User
) -> None:
    receipt = await add_receipt(session, user_a, status="failed", extraction=None)

    response = await confirm(api_a, receipt, {"amount": "12.00", "date": "2026-11-01"})

    assert response.status_code == 201, response.text
    expense = response.json()
    assert (expense["amount"], expense["currency"], expense["date"]) == (
        "12.00",
        "PLN",
        "2026-11-01",
    )


@pytest.mark.parametrize(
    ("status", "extraction", "body", "missing"),
    [
        ("done", {**EXTRACTION, "amount": None}, {}, "amount"),
        ("done", {**EXTRACTION, "date": None}, {"date": None}, "date"),
        ("failed", None, {}, "amount, date"),
    ],
)
async def test_confirm_without_a_known_amount_or_date_is_422(
    api_a: AsyncClient,
    session: AsyncSession,
    user_a: User,
    status: str,
    extraction: dict | None,
    body: dict,
    missing: str,
) -> None:
    receipt = await add_receipt(session, user_a, status=status, extraction=extraction)

    response = await confirm(api_a, receipt, body)

    assert response.status_code == 422, response.text
    assert response.json()["detail"] == f"Unknown {missing}: send it in the body"
    assert (await api_a.get(EXPENSES)).json()["total"] == 0


@pytest.mark.parametrize(
    "body",
    [
        {"is_planned": True},
        {"amount": "-1"},
        {"currency": "zloty"},
        {"tag_ids": None},
        {"receipt_id": str(uuid.uuid4())},
    ],
)
async def test_confirm_rejects_an_invalid_body(
    api_a: AsyncClient, session: AsyncSession, user_a: User, body: dict
) -> None:
    receipt = await add_receipt(session, user_a)

    response = await confirm(api_a, receipt, body)

    assert response.status_code == 422, response.text
    assert (await api_a.get(EXPENSES)).json()["total"] == 0


async def test_confirm_accepts_is_planned_false(
    api_a: AsyncClient, session: AsyncSession, user_a: User
) -> None:
    receipt = await add_receipt(session, user_a)

    response = await confirm(api_a, receipt, {"is_planned": False})

    assert response.status_code == 201, response.text


@pytest.mark.parametrize("owner", ["nobody", "user_b"])
@pytest.mark.parametrize(
    ("path", "field"),
    [("/api/v1/categories", "category_id"), ("/api/v1/tags", "tag_ids")],
)
async def test_confirm_with_an_unknown_or_foreign_reference_is_422(
    api_a: AsyncClient,
    api_b: AsyncClient,
    session: AsyncSession,
    user_a: User,
    owner: str,
    path: str,
    field: str,
) -> None:
    receipt = await add_receipt(session, user_a)
    reference = str(uuid.uuid4())
    if owner == "user_b":
        reference = (await api_b.post(path, json={"name": "theirs"})).json()["id"]
    value = [reference] if field == "tag_ids" else reference

    response = await confirm(api_a, receipt, {field: value})

    assert response.status_code == 422, response.text
    assert response.json()["detail"] == f"Unknown {field}"
    assert (await api_a.get(EXPENSES)).json()["total"] == 0


@pytest.mark.parametrize("status", ["pending", "processing"])
async def test_confirm_before_the_receipt_is_read_is_409(
    api_a: AsyncClient, session: AsyncSession, user_a: User, status: str
) -> None:
    receipt = await add_receipt(session, user_a, status=status, extraction=None)

    response = await confirm(api_a, receipt, {"amount": "12.00", "date": "2026-11-01"})

    assert response.status_code == 409, response.text
    assert response.json() == {"detail": "Receipt has not been read yet", "code": "conflict"}
    assert (await api_a.get(EXPENSES)).json()["total"] == 0


async def test_confirming_twice_is_409(
    api_a: AsyncClient, session: AsyncSession, user_a: User
) -> None:
    receipt = await add_receipt(session, user_a)
    first = await confirmed_expense(api_a, receipt)

    response = await confirm(api_a, receipt, {})

    assert response.status_code == 409, response.text
    assert response.json() == {"detail": "Receipt is already confirmed", "code": "conflict"}
    assert [item["id"] for item in (await api_a.get(EXPENSES)).json()["items"]] == [first["id"]]


@pytest.mark.parametrize("exists", [True, False])
async def test_confirm_of_a_receipt_that_is_not_yours_is_404(
    api_a: AsyncClient, api_b: AsyncClient, session: AsyncSession, user_a: User, exists: bool
) -> None:
    receipt = await add_receipt(session, user_a) if exists else Receipt(id=uuid.uuid4())

    response = await confirm(api_b, receipt, {})

    assert response.status_code == 404, response.text
    assert response.json() == {"detail": "Receipt not found", "code": "not_found"}
    assert (await api_b.get(EXPENSES)).json()["total"] == 0


@pytest.fixture
async def committed_user(engine: AsyncEngine) -> AsyncIterator[User]:
    """For a test that needs separate transactions, so its rows are committed and then removed."""
    async with AsyncSession(engine, expire_on_commit=False) as session:
        user = await add_user(session, f"{uuid.uuid4()}@example.com")
        await session.commit()
        yield user
        for model in (Receipt, Expense):
            await session.execute(delete(model).where(model.user_id == user.id))
        await session.execute(delete(User).where(User.id == user.id))
        await session.commit()


async def wait_until_blocked(session: AsyncSession, backends: int) -> None:
    query = text(
        "SELECT count(*) FROM pg_stat_activity"
        " WHERE datname = current_database() AND wait_event_type = 'Lock'"
    )
    for _ in range(500):
        await session.execute(text("SELECT pg_stat_clear_snapshot()"))
        if await session.scalar(query) >= backends:
            return
        await asyncio.sleep(0.01)
    raise AssertionError(f"{backends} backends never waited for a lock")


async def test_simultaneous_confirms_create_only_one_expense(
    make_client: ClientFactory, engine: AsyncEngine, committed_user: User
) -> None:
    async def own_session() -> AsyncIterator[AsyncSession]:
        async with AsyncSession(engine, expire_on_commit=False) as session:
            yield session

    api = await make_client({get_session: own_session, get_current_user: lambda: committed_user})
    async with AsyncSession(engine, expire_on_commit=False) as session:
        receipt = await add_receipt(session, committed_user)

    # Hold the Receipt's row until both requests wait for it, so that they surely overlap.
    async with AsyncSession(engine) as gate:
        await gate.execute(select(Receipt.id).where(Receipt.id == receipt.id).with_for_update())
        requests = [asyncio.create_task(confirm(api, receipt, {})) for _ in range(2)]
        await wait_until_blocked(gate, 2)
        await gate.rollback()
    responses = await asyncio.gather(*requests)

    assert sorted(response.status_code for response in responses) == [201, 409]
    async with AsyncSession(engine) as session:
        owned = Expense.user_id == committed_user.id
        assert await session.scalar(select(func.count()).select_from(Expense).where(owned)) == 1
