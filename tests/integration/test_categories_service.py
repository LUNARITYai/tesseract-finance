import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from tesseract_finance.models import User
from tesseract_finance.services.categories import CategoryNameTakenError, CategoryService


@pytest.fixture
def racing_service(session: AsyncSession, user_a: User, monkeypatch) -> CategoryService:
    """The pre-check passes, as when a concurrent request commits the same name after it."""

    async def name_looks_free(*args, **kwargs) -> None:
        return None

    service = CategoryService(session, user_a.id)
    monkeypatch.setattr(service, "_ensure_name_free", name_looks_free)
    return service


async def test_create_losing_a_race_on_the_name_raises_name_taken(
    racing_service: CategoryService,
) -> None:
    await racing_service.create("Vinyl")

    with pytest.raises(CategoryNameTakenError):
        await racing_service.create("vinyl")


async def test_rename_losing_a_race_on_the_name_raises_name_taken(
    racing_service: CategoryService,
) -> None:
    await racing_service.create("Vinyl")
    other = await racing_service.create("Books")

    with pytest.raises(CategoryNameTakenError):
        await racing_service.update(other.id, "VINYL")
