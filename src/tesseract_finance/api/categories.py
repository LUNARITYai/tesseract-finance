import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Response, status

from tesseract_finance.deps import CurrentUser, SessionDep
from tesseract_finance.schemas.categories import CategoryCreate, CategoryRead, CategoryUpdate
from tesseract_finance.services.categories import (
    CategoryError,
    CategoryNameTakenError,
    CategoryNotFoundError,
    CategoryService,
    GlobalCategoryError,
)

router = APIRouter(prefix="/api/v1/categories", tags=["categories"])


def get_category_service(session: SessionDep, user: CurrentUser) -> CategoryService:
    return CategoryService(session, user.id)


Service = Annotated[CategoryService, Depends(get_category_service)]


def http_error(exc: CategoryError) -> HTTPException:
    if isinstance(exc, CategoryNotFoundError):
        return HTTPException(status.HTTP_404_NOT_FOUND, "Category not found")
    if isinstance(exc, GlobalCategoryError):
        return HTTPException(status.HTTP_403_FORBIDDEN, "Global categories are read-only")
    if isinstance(exc, CategoryNameTakenError):
        return HTTPException(status.HTTP_409_CONFLICT, "Category name already in use")
    raise exc


@router.get("")
async def list_categories(service: Service) -> list[CategoryRead]:
    return [CategoryRead.model_validate(item) for item in await service.list()]


@router.post("", status_code=status.HTTP_201_CREATED)
async def create_category(body: CategoryCreate, service: Service) -> CategoryRead:
    try:
        return CategoryRead.model_validate(await service.create(body.name))
    except CategoryError as exc:
        raise http_error(exc) from exc


@router.patch("/{category_id}")
async def update_category(
    category_id: uuid.UUID, body: CategoryUpdate, service: Service
) -> CategoryRead:
    try:
        return CategoryRead.model_validate(await service.update(category_id, body.name))
    except CategoryError as exc:
        raise http_error(exc) from exc


@router.delete("/{category_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_category(category_id: uuid.UUID, service: Service) -> Response:
    try:
        await service.delete(category_id)
    except CategoryError as exc:
        raise http_error(exc) from exc
    return Response(status_code=status.HTTP_204_NO_CONTENT)
