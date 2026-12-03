import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, UploadFile, status

from tesseract_finance.api.expenses import reject_unknown_references
from tesseract_finance.deps import CurrentUser, SessionDep, StorageDep
from tesseract_finance.schemas.expenses import ExpenseRead
from tesseract_finance.schemas.receipts import (
    MissingFieldsError,
    ReceiptAccepted,
    ReceiptConfirm,
    ReceiptRead,
)
from tesseract_finance.services.images import UnsupportedImageError
from tesseract_finance.services.receipts import (
    ReceiptAlreadyConfirmedError,
    ReceiptNotReadError,
    ReceiptService,
)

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


@router.post("/{receipt_id}/confirm", status_code=status.HTTP_201_CREATED)
async def confirm_receipt(
    receipt_id: uuid.UUID, service: Service, body: ReceiptConfirm | None = None
) -> ExpenseRead:
    try:
        with reject_unknown_references():
            expense = await service.confirm(receipt_id, body or ReceiptConfirm())
    except ReceiptNotReadError:
        raise HTTPException(status.HTTP_409_CONFLICT, "Receipt has not been read yet") from None
    except ReceiptAlreadyConfirmedError:
        raise HTTPException(status.HTTP_409_CONFLICT, "Receipt is already confirmed") from None
    except MissingFieldsError as error:
        detail = f"Unknown {', '.join(error.names)}: send it in the body"
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, detail) from None
    if expense is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Receipt not found")
    return ExpenseRead.model_validate(expense)
