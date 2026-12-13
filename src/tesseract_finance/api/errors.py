from fastapi import HTTPException


class ApiError(HTTPException):
    """An error whose ``code`` says more than its status does."""

    def __init__(self, status_code: int, detail: str, code: str) -> None:
        super().__init__(status_code, detail)
        self.code = code
