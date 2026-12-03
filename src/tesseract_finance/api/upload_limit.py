"""``MAX_UPLOAD_MB``, enforced while the request body arrives.

FastAPI reads and spools a whole multipart body before the handler runs, so a check in the
handler alone would let a client send any amount of data first.
"""

from collections.abc import Callable, Coroutine
from typing import Any

from fastapi import Request, Response, status
from fastapi.routing import APIRoute
from starlette.types import Message

from tesseract_finance.api.errors import ApiError
from tesseract_finance.config import get_settings

# Room for the multipart boundaries and part headers around the file.
_ENVELOPE_BYTES = 64 * 1024


def file_too_large() -> ApiError:
    limit = get_settings().max_upload_mb
    return ApiError(
        status.HTTP_413_CONTENT_TOO_LARGE,
        f"The file is larger than {limit} MB",
        # Pinned: the status phrase it would be derived from changed in Python 3.13.
        "request_entity_too_large",
    )


class UploadLimitRoute(APIRoute):
    """Stops reading the body once it cannot hold a file within the limit.

    Not FastAPI's ``max_body_size``: given a too large ``Content-Length``, that answers in
    plain text instead of our error shape.
    """

    def get_route_handler(self) -> Callable[[Request], Coroutine[Any, Any, Response]]:
        handle = super().get_route_handler()

        async def handle_within_limit(request: Request) -> Response:
            limit = get_settings().max_upload_bytes + _ENVELOPE_BYTES
            received = 0

            async def receive() -> Message:
                nonlocal received
                message = await request.receive()
                received += len(message.get("body", b""))
                if received > limit:
                    raise file_too_large()
                return message

            return await handle(Request(request.scope, receive))

        return handle_within_limit
