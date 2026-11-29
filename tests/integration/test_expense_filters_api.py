from httpx import AsyncClient

URL = "/api/v1/expenses"


async def create(api: AsyncClient, **overrides: object) -> dict:
    body = {"amount": "25.00", "date": "2026-11-23", **overrides}
    response = await api.post(URL, json=body)
    assert response.status_code == 201, response.text
    return response.json()


def days(body: dict) -> list[str]:
    return sorted(item["date"] for item in body["items"])


async def test_list_filters_by_inclusive_date_range(api_a: AsyncClient) -> None:
    for day in ("2026-10-31", "2026-11-01", "2026-11-15", "2026-11-30", "2026-12-01"):
        await create(api_a, date=day)

    both = await api_a.get(URL, params={"start_date": "2026-11-01", "end_date": "2026-11-30"})
    since = await api_a.get(URL, params={"start_date": "2026-11-30"})
    until = await api_a.get(URL, params={"end_date": "2026-11-01"})

    assert days(both.json()) == ["2026-11-01", "2026-11-15", "2026-11-30"]
    assert days(since.json()) == ["2026-11-30", "2026-12-01"]
    assert days(until.json()) == ["2026-10-31", "2026-11-01"]


async def test_list_filters_by_planned_status(api_a: AsyncClient) -> None:
    await create(api_a, description="plan", is_planned=True)
    await create(api_a, description="real", is_planned=False)

    planned = (await api_a.get(URL, params={"is_planned": "true"})).json()
    realized = (await api_a.get(URL, params={"is_planned": "false"})).json()

    assert [i["description"] for i in planned["items"]] == ["plan"]
    assert [i["description"] for i in realized["items"]] == ["real"]


async def test_list_filters_by_currency_case_insensitively(api_a: AsyncClient) -> None:
    await create(api_a, description="zl", currency="PLN")
    await create(api_a, description="eur", currency="EUR")

    body = (await api_a.get(URL, params={"currency": "pln"})).json()

    assert [i["description"] for i in body["items"]] == ["zl"]


async def test_filters_combine_and_total_and_pagination_use_the_filtered_list(
    api_a: AsyncClient,
) -> None:
    for day in ("2026-11-01", "2026-11-02", "2026-11-03"):
        await create(api_a, date=day, currency="EUR", is_planned=True)
    await create(api_a, date="2026-11-02", currency="PLN", is_planned=True)
    await create(api_a, date="2026-11-02", currency="EUR", is_planned=False)

    params = {
        "currency": "eur",
        "is_planned": "true",
        "start_date": "2026-11-02",
        "limit": 1,
        "offset": 1,
    }
    body = (await api_a.get(URL, params=params)).json()

    assert body["total"] == 2
    assert days(body) == ["2026-11-02"]


async def test_filters_never_expose_another_users_expenses(
    api_a: AsyncClient, api_b: AsyncClient
) -> None:
    await create(api_a, date="2026-11-10", currency="EUR", is_planned=True)

    params = {
        "currency": "EUR",
        "is_planned": "true",
        "start_date": "2026-11-01",
        "end_date": "2026-11-30",
    }
    body = (await api_b.get(URL, params=params)).json()

    assert body["items"] == []
    assert body["total"] == 0


async def test_list_rejects_invalid_filter_values(api_a: AsyncClient) -> None:
    for params in ({"start_date": "nope"}, {"is_planned": "maybe"}, {"currency": "PLNX"}):
        assert (await api_a.get(URL, params=params)).status_code == 422
