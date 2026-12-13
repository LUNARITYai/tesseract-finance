import uuid
from typing import Annotated, TypeVar

from fastapi import APIRouter, Depends, HTTPException, Query, Response, UploadFile, status

from tesseract_finance.api.errors import ApiError
from tesseract_finance.api.expenses import reject_unknown_references
from tesseract_finance.api.upload_limit import UploadLimitRoute, file_too_large
from tesseract_finance.config import get_settings
from tesseract_finance.deps import CurrentUser, Pagination, SessionDep, StorageDep
from tesseract_finance.schemas.expenses import ExpenseRead
from tesseract_finance.schemas.pagination import Page
from tesseract_finance.schemas.receipts import (
    ReceiptAccepted,
    ReceiptConfirm,
    ReceiptFilters,
    ReceiptRead,
)
from tesseract_finance.services.images import ImageTooLargeError, UnsupportedImageError
from tesseract_finance.services.receipts import (
    MissingFieldsError,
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
T = TypeVar("T")


def not_found() -> HTTPException:
    return HTTPException(status.HTTP_404_NOT_FOUND, "Receipt not found")


def found(result: T | None) -> T:
    if result is None:
        raise not_found()
    return result


async def upload_receipt(file: UploadFile, service: Service) -> ReceiptAccepted:
    # A parsed file part knows its size.
    if file.size > get_settings().max_upload_bytes:
        raise file_too_large()
    try:
        receipt = await service.upload(await file.read())
    except ImageTooLargeError:
        raise ApiError(
            status.HTTP_400_BAD_REQUEST, "The image has too many pixels", "image_too_large"
        ) from None
    except UnsupportedImageError:
        raise HTTPException(
            status.HTTP_415_UNSUPPORTED_MEDIA_TYPE, "Only PNG, JPEG and WebP images are accepted"
        ) from None
    return ReceiptAccepted.model_validate(receipt)


router.add_api_route(
    "",
    upload_receipt,
    methods=["POST"],
    status_code=status.HTTP_202_ACCEPTED,
    route_class_override=UploadLimitRoute,
)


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
    return ReceiptRead.model_validate(found(await service.get(receipt_id)))


@router.get(
    "/{receipt_id}/image",
    response_class=Response,
    responses={200: {"content": {"image/*": {"schema": {"type": "string", "format": "binary"}}}}},
)
async def get_receipt_image(receipt_id: uuid.UUID, service: Service) -> Response:
    data, content_type = found(await service.image(receipt_id))
    return Response(
        data,
        media_type=content_type,
        # Never anything but that image to the browser, and never kept by a shared cache.
        headers={
            "Content-Disposition": "inline",
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "private",
        },
    )


@router.delete("/{receipt_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_receipt(receipt_id: uuid.UUID, service: Service) -> Response:
    if not await service.delete(receipt_id):
        raise not_found()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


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
    return ExpenseRead.model_validate(found(expense))
