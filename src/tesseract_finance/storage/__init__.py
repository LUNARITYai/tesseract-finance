from pathlib import Path

from tesseract_finance.storage.base import Storage
from tesseract_finance.storage.local import LocalStorage


def create_storage(storage_dir: Path) -> Storage:
    """The Storage the API and the worker both use."""
    return LocalStorage(storage_dir)


__all__ = ["LocalStorage", "Storage", "create_storage"]
