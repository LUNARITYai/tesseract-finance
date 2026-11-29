import uuid

from httpx import AsyncClient

URL = "/api/v1/expenses"
CATEGORIES = "/api/v1/categories"


async def category_id(api: AsyncClient, name: str) -> str:
    items = (await api.get(CATEGORIES)).json()
    return next(item["id"] for item in items if item["name"] == name)


async def own_category(api: AsyncClient, name: str) -> str:
    response = await api.post(CATEGORIES, json={"name": name})
    assert response.status_code == 201, response.text
    return response.json()["id"]


async def create(api: AsyncClient, **overrides: object) -> dict:
    response = await api.post(URL, json={"amount": "25.00", "date": "2026-11-23", **overrides})
    assert response.status_code == 201, response.text
    return response.json()


async def test_expense_without_a_category_has_null_category_id(api_a: AsyncClient) -> None:
    assert (await create(api_a))["category_id"] is None


async def test_create_with_a_global_or_own_category_shows_category_id(api_a: AsyncClient) -> None:
    groceries = await category_id(api_a, "Groceries")
    vinyl = await own_category(api_a, "Vinyl")

    first = await create(api_a, category_id=groceries)
    second = await create(api_a, category_id=vinyl)

    assert first["category_id"] == groceries
    assert second["category_id"] == vinyl
    fetched = (await api_a.get(f"{URL}/{second['id']}")).json()
    assert fetched["category_id"] == vinyl


async def test_patch_changes_and_removes_the_category(api_a: AsyncClient) -> None:
    groceries = await category_id(api_a, "Groceries")
    transport = await category_id(api_a, "Transport")
    expense = await create(api_a, category_id=groceries)

    changed = (await api_a.patch(f"{URL}/{expense['id']}", json={"category_id": transport})).json()
    untouched = (await api_a.patch(f"{URL}/{expense['id']}", json={"description": "x"})).json()
    removed = (await api_a.patch(f"{URL}/{expense['id']}", json={"category_id": None})).json()

    assert changed["category_id"] == transport
    assert untouched["category_id"] == transport
    assert removed["category_id"] is None


async def test_unknown_or_foreign_category_returns_422(
    api_a: AsyncClient, api_b: AsyncClient
) -> None:
    foreign = await own_category(api_b, "Secret")
    expense = await create(api_a)

    for bad in (str(uuid.uuid4()), foreign):
        body = {"amount": "1", "date": "2026-11-23", "category_id": bad}
        assert (await api_a.post(URL, json=body)).status_code == 422
        patch = await api_a.patch(f"{URL}/{expense['id']}", json={"category_id": bad})
        assert patch.status_code == 422


async def test_deleting_a_category_keeps_its_expenses_with_null_category(
    api_a: AsyncClient,
) -> None:
    vinyl = await own_category(api_a, "Vinyl")
    expense = await create(api_a, category_id=vinyl)

    assert (await api_a.delete(f"{CATEGORIES}/{vinyl}")).status_code == 204

    fetched = await api_a.get(f"{URL}/{expense['id']}")
    assert fetched.status_code == 200
    assert fetched.json()["category_id"] is None


async def test_filter_by_category_combines_with_other_filters(api_a: AsyncClient) -> None:
    groceries = await category_id(api_a, "Groceries")
    transport = await category_id(api_a, "Transport")
    await create(api_a, description="hit", category_id=groceries, currency="EUR")
    await create(api_a, description="wrong currency", category_id=groceries, currency="PLN")
    await create(api_a, description="wrong category", category_id=transport, currency="EUR")
    await create(api_a, description="none", currency="EUR")

    params = {"category_id": groceries, "currency": "eur"}
    body = (await api_a.get(URL, params=params)).json()

    assert [i["description"] for i in body["items"]] == ["hit"]
    assert body["total"] == 1


async def test_filter_by_another_users_category_returns_empty(
    api_a: AsyncClient, api_b: AsyncClient
) -> None:
    secret = await own_category(api_b, "Secret")
    await create(api_b, category_id=secret)
    await create(api_a)

    body = (await api_a.get(URL, params={"category_id": secret})).json()

    assert body["items"] == []
    assert body["total"] == 0
