from typing import Protocol


class Storage(Protocol):
    """Where Receipt photos live. A key is a relative path such as ``{user}/{receipt}.png``."""

    async def save(self, key: str, data: bytes) -> None: ...

    async def open(self, key: str) -> bytes:
        """Raises ``FileNotFoundError`` if nothing is stored under ``key``."""
        ...

    async def delete(self, key: str) -> None:
        """Deleting a key that is not there is not an error."""
        ...
