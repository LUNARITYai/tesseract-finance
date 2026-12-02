import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Response, status

from tesseract_finance.deps import CurrentUser, SessionDep
from tesseract_finance.schemas.tags import TagCreate, TagRead, TagUpdate
from tesseract_finance.services.tags import DuplicateTagNameError, TagService

router = APIRouter(prefix="/api/v1/tags", tags=["tags"])


def get_tag_service(session: SessionDep, user: CurrentUser) -> TagService:
    return TagService(session, user.id)


Service = Annotated[TagService, Depends(get_tag_service)]


def not_found() -> HTTPException:
    return HTTPException(status.HTTP_404_NOT_FOUND, "Tag not found")


def conflict() -> HTTPException:
    return HTTPException(status.HTTP_409_CONFLICT, "A tag with this name already exists")


@router.post("", status_code=status.HTTP_201_CREATED)
async def create_tag(body: TagCreate, service: Service) -> TagRead:
    try:
        return TagRead.model_validate(await service.create(body.name))
    except DuplicateTagNameError:
        raise conflict() from None


@router.get("")
async def list_tags(service: Service) -> list[TagRead]:
    return [TagRead.model_validate(tag) for tag in await service.list()]


@router.patch("/{tag_id}")
async def update_tag(tag_id: uuid.UUID, body: TagUpdate, service: Service) -> TagRead:
    try:
        tag = await service.rename(tag_id, body.name)
    except DuplicateTagNameError:
        raise conflict() from None
    if tag is None:
        raise not_found()
    return TagRead.model_validate(tag)


@router.delete("/{tag_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_tag(tag_id: uuid.UUID, service: Service) -> Response:
    if not await service.delete(tag_id):
        raise not_found()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
