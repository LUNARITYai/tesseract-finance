import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, UploadFile, status

from tesseract_finance.deps import CurrentUser, SessionDep, StorageDep
from tesseract_finance.schemas.receipts import ReceiptAccepted, ReceiptRead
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


@router.get("/{receipt_id}")
async def get_receipt(receipt_id: uuid.UUID, service: Service) -> ReceiptRead:
    receipt = await service.get(receipt_id)
    if receipt is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Receipt not found")
    return ReceiptRead.model_validate(receipt)
