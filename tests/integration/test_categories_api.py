import pytest
from httpx import AsyncClient
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from tesseract_finance.models import Category

URL = "/api/v1/categories"
SEEDED = {"Groceries", "Transport", "Housing", "Health", "Entertainment", "Music gear", "Other"}


async def test_list_returns_the_seeded_global_categories(api_a: AsyncClient) -> None:
    response = await api_a.get(URL)

    assert response.status_code == 200
    items = response.json()
    assert {item["name"] for item in items} == SEEDED
    assert all(item["is_global"] is True for item in items)
    assert all(set(item) == {"id", "name", "is_global"} for item in items)


async def test_global_category_names_are_unique_ignoring_case(session: AsyncSession) -> None:
    session.add(Category(name="groceries"))

    with pytest.raises(IntegrityError):
        await session.flush()
