"""Reads an Extraction off a Receipt's raw text. Pure: the same text and upload date always give
the same result.
"""

import datetime as dt
import re
from decimal import Decimal

from pydantic import BaseModel, ConfigDict

from tesseract_finance.schemas.money import Amount, parse_amount

# Bump whenever the rules change. Old Receipts are never re-extracted automatically.
EXTRACTOR_VERSION = 1

_TOTAL_KEYWORD = re.compile(
    r"(?<![^\W\d_])(?:SUMA|RAZEM|TOTAL|DO\s+ZAPŁATY)(?![^\W\d_])", re.IGNORECASE
)
_TAX = re.compile(r"(?<![^\W\d_])(?:PTU|TAX|VAT)(?![^\W\d_])", re.IGNORECASE)
# "incl. VAT", "z PTU", "VAT included": the total then has the tax in it.
_TAX_INCLUDED = re.compile(
    r"(?<![^\W\d_])(?:(?:INC|INCL|INCLUDING|INCLUSIVE\s+OF|WITH|Z)\.?\s*(?:PTU|TAX|VAT)"
    r"|(?:PTU|TAX|VAT)\s+(?:INCL|INCLUDED|INCLUSIVE))(?![^\W\d_])",
    re.IGNORECASE,
)
# Two decimals, and not a piece of a date or a percentage. Thousands groups are matched so that
# "1 234,56" is rejected as a whole instead of being read as "234,56".
_NUMBER = re.compile(r"(?<!\d)(?<!\d[.,])-?\d+(?:[.,' \u00a0]\d{3})*[.,]\d{2}(?!\d|[.,]\d|\s?%)")
# What may touch a number from the left and end in a letter.
_CURRENCY_PREFIX = re.compile(r"(?<![^\W_])(?:PLN|zł|EUR|USD)$", re.IGNORECASE)
# DD-MM-YYYY, DD.MM.YYYY or YYYY-MM-DD.
_DATE = re.compile(
    r"(?<!\d)(?:(?P<day>\d{2})(?P<sep>[.-])(?P<month>\d{2})(?P=sep)(?P<year>\d{4})"
    r"|(?P<iso>\d{4}-\d{2}-\d{2}))(?!\d)"
)
# In priority order: a Polish receipt may also quote an exchange rate. A code must not be part of
# a longer word, but may touch digits ("25,00zł").
_CURRENCIES = (
    ("PLN", re.compile(r"(?<![^\W\d_])(?:PLN|zł)(?![^\W\d_])", re.IGNORECASE)),
    ("EUR", re.compile(r"(?<![^\W\d_])EUR(?![^\W\d_])|€", re.IGNORECASE)),
    ("USD", re.compile(r"(?<![^\W\d_])USD(?![^\W\d_])|\$", re.IGNORECASE)),
)


class Extraction(BaseModel):
    model_config = ConfigDict(frozen=True)

    amount: Amount | None
    currency: str | None
    date: dt.date | None


def extract(raw_text: str, uploaded_on: dt.date) -> Extraction:
    return Extraction(
        amount=_amount(raw_text),
        currency=_currency(raw_text),
        date=_date(raw_text, uploaded_on),
    )


def _amount(raw_text: str) -> Decimal | None:
    """The rightmost number after the keyword on the last total line, tax lines aside. There is
    no fallback, not even to an earlier total line when the last one cannot be read: a wrong
    amount is worse than none.
    """
    for line in reversed(raw_text.splitlines()):
        keyword = _TOTAL_KEYWORD.search(line)
        if keyword is None or (_TAX.search(line) and not _TAX_INCLUDED.search(line)):
            continue
        rest = line[keyword.end() :]
        numbers = list(_NUMBER.finditer(rest))
        if not numbers:
            if _holds_a_figure(rest):
                return None
            continue
        if _is_tail_of_a_garble(rest, numbers[-1].start()):
            return None
        try:
            return parse_amount(numbers[-1][0].replace(",", "."))
        except ValueError:
            return None
    return None


def _is_tail_of_a_garble(text: str, start: int) -> bool:
    """Whether the number at ``start`` is only the readable end of a longer one, as ``5,75`` is of
    ``3O5,75``: what touches it has a digit, or ends in a letter that is not of a currency code.
    """
    glued = re.search(r"\S*$", text[:start])[0]
    if any(character.isdigit() for character in glued):
        return True
    return glued[-1:].isalpha() and not _CURRENCY_PREFIX.search(glued)


def _holds_a_figure(text: str) -> bool:
    """Whether the text seems to give an amount, however badly it was read."""
    return any(character.isdigit() for character in text) or _currency(text) is not None


def _date(raw_text: str, uploaded_on: dt.date) -> dt.date | None:
    """The first real date in the text that is not in the future. One day of slack covers
    time zones.
    """
    latest = uploaded_on + dt.timedelta(days=1)
    for match in _DATE.finditer(raw_text):
        iso = match["iso"] or f"{match['year']}-{match['month']}-{match['day']}"
        try:
            found = dt.date.fromisoformat(iso)
        except ValueError:
            continue
        if found <= latest:
            return found
    return None


def _currency(raw_text: str) -> str | None:
    return next((code for code, pattern in _CURRENCIES if pattern.search(raw_text)), None)
