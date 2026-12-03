import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, Response, UploadFile, status

from tesseract_finance.deps import CurrentUser, Pagination, SessionDep, StorageDep
from tesseract_finance.schemas.pagination import Page
from tesseract_finance.schemas.receipts import ReceiptAccepted, ReceiptFilters, ReceiptRead
from tesseract_finance.services.images import UnsupportedImageError
from tesseract_finance.services.receipts import ReceiptService

router = APIRouter(prefix="/api/v1/receipts", tags=["receipts"])


def get_receipt_service(
    session: SessionDep, user: CurrentUser, storage: StorageDep
) -> ReceiptService:
    return ReceiptService(session, user.id, storage)


Service = Annotated[ReceiptService, Depends(get_receipt_service)]


@router.post("", status_code=status.HTTP_202_ACCEPTED)
async def upload_receipt(file: UploadFile, service: Service) -> ReceiptAccepted:
    try:
        receipt = await service.upload(await file.read())
    except UnsupportedImageError:
        raise HTTPException(
            status.HTTP_415_UNSUPPORTED_MEDIA_TYPE, "Only PNG and JPEG images are accepted"
        ) from None
    return ReceiptAccepted.model_validate(receipt)


@router.get("")
async def list_receipts(
    page: Pagination, filters: Annotated[ReceiptFilters, Query()], service: Service
) -> Page[ReceiptRead]:
    items, total = await service.list(page, filters)
    return Page[ReceiptRead](
        items=[ReceiptRead.model_validate(item) for item in items],
        total=total,
        limit=page.limit,
        offset=page.offset,
    )


@router.get("/{receipt_id}")
async def get_receipt(receipt_id: uuid.UUID, service: Service) -> ReceiptRead:
    receipt = await service.get(receipt_id)
    if receipt is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Receipt not found")
    return ReceiptRead.model_validate(receipt)


@router.delete("/{receipt_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_receipt(receipt_id: uuid.UUID, service: Service) -> Response:
    if not await service.delete(receipt_id):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Receipt not found")
    return Response(status_code=status.HTTP_204_NO_CONTENT)
