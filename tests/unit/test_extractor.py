import datetime as dt
from decimal import Decimal

import pytest

from tesseract_finance.ocr.extractor import EXTRACTOR_VERSION, Extraction, extract

UPLOADED_ON = dt.date(2026, 11, 24)


def test_empty_text_gives_an_empty_extraction() -> None:
    assert extract("", UPLOADED_ON) == Extraction(amount=None, currency=None, date=None)


def test_extractor_version_starts_at_one() -> None:
    assert EXTRACTOR_VERSION == 1


@pytest.mark.parametrize(
    "line",
    [
        "SUMA 25,00",
        "SUMA PLN 25,00",
        "RAZEM: 25.00",
        "TOTAL $25.00",
        "DO ZAPŁATY 25,00 zł",
        "Do zapłaty: 25,00zł",
        "total.....25.00",
    ],
)
def test_amount_is_read_after_a_total_keyword(line: str) -> None:
    amount = extract(f"SKLEP TESTOWY\n{line}\n", UPLOADED_ON).amount

    assert amount == Decimal("25.00")
    assert amount.as_tuple().exponent == -2


def test_last_total_line_wins() -> None:
    text = "SUMA PTU 4,67\nSUMA PLN 25,00\nGOTÓWKA 50,00\nRESZTA 25,00"

    assert extract(text, UPLOADED_ON).amount == Decimal("25.00")


def test_rightmost_amount_on_a_total_line_wins() -> None:
    assert extract("RAZEM 20,33 4,67 25,00", UPLOADED_ON).amount == Decimal("25.00")


@pytest.mark.parametrize(
    "text",
    [
        "GOTÓWKA 50,00",
        "Chleb 4,50\nMasło 8,99",
        "25,00 SUMA",
        "SUMA\n25,00",
        "SUBTOTAL 20.00",
        "TOTAL ITEMS 3",
        "TOTAL VAT 23,00%",
        "RAZEM 23.11.2026",
    ],
)
def test_amount_is_empty_without_a_total_line(text: str) -> None:
    assert extract(text, UPLOADED_ON).amount is None


@pytest.mark.parametrize(
    "last_total",
    [
        "SUMA PLN 1 234,56",
        "SUMA PLN 1.234,56",
        "TOTAL 1,234.56",
        "SUMA 0,00",
        "SUMA -5,00",
        "SUMA 99999999999,00",
    ],
)
def test_amount_is_empty_when_the_last_total_cannot_be_trusted(last_total: str) -> None:
    """Falling back to an earlier total line, or to part of the number, would be a guess."""
    assert extract(f"SUMA 230,84\n{last_total}", UPLOADED_ON).amount is None


@pytest.mark.parametrize(
    "tax_line", ["TOTAL TAX 2.00", "SUMA PTU 2,00", "RAZEM VAT: 2,00", "VAT TOTAL 2.00"]
)
def test_a_tax_line_is_not_a_total(tax_line: str) -> None:
    assert extract(f"TOTAL 27.00\n{tax_line}", UPLOADED_ON).amount == Decimal("27.00")
    assert extract(tax_line, UPLOADED_ON).amount is None


@pytest.mark.parametrize(
    "line",
    [
        "TOTAL INCL. VAT 10.00",
        "TOTAL (INCL VAT) 10.00",
        "TOTAL INCLUDING TAX 10.00",
        "TOTAL WITH TAX 10.00",
        "TOTAL VAT INCLUDED 10.00",
        "SUMA Z VAT 10,00",
        "RAZEM Z PTU 10,00",
        "TOTAL PRIVATE HIRE 10.00",  # "VAT" inside a word is not the tax
    ],
)
def test_a_total_that_includes_tax_is_a_total(line: str) -> None:
    assert extract(f"TOTAL 8.00\n{line}", UPLOADED_ON).amount == Decimal("10.00")


@pytest.mark.parametrize(
    "unreadable",
    ["SUMA PLN 3O,75", "TOTAL $3O.OO", "SUMA PLN SO,OO", "RAZEM: 30,7", "DO ZAPŁATY 30 75"],
)
def test_amount_is_empty_when_a_later_total_cannot_be_read(unreadable: str) -> None:
    """The earlier total is then something else, such as a subtotal or the tax."""
    assert extract(f"SUMA 5,75\n{unreadable}", UPLOADED_ON).amount is None


@pytest.mark.parametrize(
    "garbled",
    ["SUMA 3O5,75", "SUMA PLN SO5,75", "SUMA O5,75", "TOTAL 1O.234,56", "SUMA PLN3O5,75"],
)
def test_amount_is_empty_rather_than_the_readable_tail_of_a_garbled_number(garbled: str) -> None:
    assert extract(f"SUMA 230,84\n{garbled}", UPLOADED_ON).amount is None


@pytest.mark.parametrize(
    "line",
    ["TOTAL €5.00", "TOTAL $5.00", "SUMA PLN5,00", "SUMA zł5,00", "TOTAL:EUR5.00", "SUMA5,00"],
)
def test_amount_may_be_glued_to_a_currency_or_punctuation(line: str) -> None:
    assert extract(line, UPLOADED_ON).amount == Decimal("5.00")


def test_a_later_line_with_a_keyword_but_no_figure_is_passed_over() -> None:
    assert extract("SUMA 25,00\nRAZEM DBAMY O PLANETĘ", UPLOADED_ON).amount == Decimal("25.00")


@pytest.mark.parametrize("written", ["23-11-2026", "23.11.2026", "2026-11-23"])
def test_date_is_read_in_each_format(written: str) -> None:
    text = f"SKLEP TESTOWY\n{written} 14:05\nSUMA 25,00"

    assert extract(text, UPLOADED_ON).date == dt.date(2026, 11, 23)


def test_date_up_to_one_day_after_upload_is_kept() -> None:
    assert extract("25.11.2026", UPLOADED_ON).date == dt.date(2026, 11, 25)


def test_later_dates_are_ignored() -> None:
    assert extract("26.11.2026", UPLOADED_ON).date is None
    assert extract("Zwrot do 07.12.2026\n23.11.2026", UPLOADED_ON).date == dt.date(2026, 11, 23)


def test_first_usable_date_wins() -> None:
    assert extract("2026-11-23\nKarta od 01.02.2024", UPLOADED_ON).date == dt.date(2026, 11, 23)


@pytest.mark.parametrize(
    "text",
    [
        "31.02.2026",
        "23.13.2026",
        "23/11/2026",
        "23.11.26",
        "23-11.2026",
        "123.11.20261",
        "NIP 000-000-00-00",
    ],
)
def test_date_is_empty_when_nothing_is_a_date(text: str) -> None:
    assert extract(text, UPLOADED_ON).date is None


@pytest.mark.parametrize(
    ("text", "currency"),
    [
        ("SUMA PLN 25,00", "PLN"),
        ("SUMA 25,00 zł", "PLN"),
        ("SUMA 25,00ZŁ", "PLN"),
        ("TOTAL 25.00 EUR", "EUR"),
        ("TOTAL €25.00", "EUR"),
        ("TOTAL USD25.00", "USD"),
        ("TOTAL $25.00", "USD"),
    ],
)
def test_currency_is_recognised(text: str, currency: str) -> None:
    assert extract(text, UPLOADED_ON).currency == currency


@pytest.mark.parametrize("text", ["SUMA 25,00", "EUROSPAR", "Złote Tarasy", "TOTAL GBP 25.00"])
def test_currency_is_empty_when_not_recognised(text: str) -> None:
    assert extract(text, UPLOADED_ON).currency is None


def test_pln_wins_over_a_foreign_currency_on_the_same_receipt() -> None:
    text = "Kurs 1 EUR = 4,30 PLN\nSUMA PLN 43,00"

    assert extract(text, UPLOADED_ON).currency == "PLN"


def test_whole_receipt_gives_a_full_extraction() -> None:
    text = """\
SKLEP TESTOWY SP. Z O.O.
2026-11-23            14:05
Chleb          1 x 4,50   4,50A
Kawa          1 x 20,50  20,50A
SPRZEDAŻ OPODATKOWANA A  25,00
PTU A 23%                 4,67
SUMA PTU                  4,67
SUMA PLN                 25,00
GOTÓWKA                  50,00
RESZTA                   25,00
"""

    assert extract(text, UPLOADED_ON).model_dump(mode="json") == {
        "amount": "25.00",
        "currency": "PLN",
        "date": "2026-11-23",
    }
