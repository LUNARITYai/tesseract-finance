from typing import Annotated

from fastapi import APIRouter, Depends

from tesseract_finance.deps import CurrentUser, SessionDep
from tesseract_finance.schemas.categories import CategoryRead
from tesseract_finance.services.categories import CategoryService

router = APIRouter(prefix="/api/v1/categories", tags=["categories"])


def get_category_service(session: SessionDep, user: CurrentUser) -> CategoryService:
    return CategoryService(session, user.id)


Service = Annotated[CategoryService, Depends(get_category_service)]


@router.get("")
async def list_categories(service: Service) -> list[CategoryRead]:
    return [CategoryRead.model_validate(item) for item in await service.list()]
