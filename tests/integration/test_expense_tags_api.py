import uuid

from httpx import AsyncClient

URL = "/api/v1/expenses"
TAGS = "/api/v1/tags"


async def tag(api: AsyncClient, name: str) -> dict:
    response = await api.post(TAGS, json={"name": name})
    assert response.status_code == 201, response.text
    return response.json()


async def create(api: AsyncClient, **overrides: object) -> dict:
    body = {"amount": "25.00", "date": "2026-11-23", **overrides}
    response = await api.post(URL, json=body)
    assert response.status_code == 201, response.text
    return response.json()


def refs(*tags: dict) -> list[dict]:
    return [{"id": t["id"], "name": t["name"]} for t in tags]


async def test_create_with_tag_ids_returns_tags(api_a: AsyncClient) -> None:
    band = await tag(api_a, "Band")
    trip = await tag(api_a, "Trip")

    expense = await create(api_a, tag_ids=[band["id"], trip["id"]])

    assert expense["tags"] == refs(band, trip)
    fetched = (await api_a.get(f"{URL}/{expense['id']}")).json()
    assert fetched["tags"] == expense["tags"]


async def test_expense_without_tags_has_empty_tags(api_a: AsyncClient) -> None:
    assert (await create(api_a))["tags"] == []


async def test_patch_tag_ids_replaces_the_whole_set(api_a: AsyncClient) -> None:
    band = await tag(api_a, "Band")
    trip = await tag(api_a, "Trip")
    expense = await create(api_a, tag_ids=[band["id"]])

    response = await api_a.patch(f"{URL}/{expense['id']}", json={"tag_ids": [trip["id"]]})

    assert response.status_code == 200
    assert response.json()["tags"] == refs(trip)


async def test_patch_empty_tag_ids_clears_tags(api_a: AsyncClient) -> None:
    band = await tag(api_a, "Band")
    expense = await create(api_a, tag_ids=[band["id"]])

    response = await api_a.patch(f"{URL}/{expense['id']}", json={"tag_ids": []})

    assert response.json()["tags"] == []


async def test_patch_without_tag_ids_leaves_tags_unchanged(api_a: AsyncClient) -> None:
    band = await tag(api_a, "Band")
    expense = await create(api_a, tag_ids=[band["id"]])

    response = await api_a.patch(f"{URL}/{expense['id']}", json={"description": "x"})

    assert response.json()["tags"] == refs(band)


async def test_duplicate_tag_ids_are_accepted_once(api_a: AsyncClient) -> None:
    band = await tag(api_a, "Band")

    expense = await create(api_a, tag_ids=[band["id"], band["id"]])

    assert expense["tags"] == refs(band)


async def test_unknown_tag_id_is_422(api_a: AsyncClient) -> None:
    unknown = [str(uuid.uuid4())]
    expense = await create(api_a)

    post = await api_a.post(URL, json={"amount": "1.00", "date": "2026-11-23", "tag_ids": unknown})
    patch = await api_a.patch(f"{URL}/{expense['id']}", json={"tag_ids": unknown})

    assert post.status_code == 422
    assert patch.status_code == 422


async def test_foreign_tag_id_is_422_and_changes_nothing(
    api_a: AsyncClient, api_b: AsyncClient
) -> None:
    theirs = await tag(api_b, "Theirs")
    mine = await tag(api_a, "Mine")
    expense = await create(api_a, tag_ids=[mine["id"]])
    body = {"amount": "1.00", "date": "2026-11-23", "tag_ids": [theirs["id"]]}

    post = await api_a.post(URL, json=body)
    patch = await api_a.patch(f"{URL}/{expense['id']}", json={"tag_ids": [theirs["id"]]})

    assert post.status_code == 422
    assert patch.status_code == 422
    assert (await api_a.get(f"{URL}/{expense['id']}")).json()["tags"] == refs(mine)
    assert (await api_a.get(URL)).json()["total"] == 1


async def test_deleting_a_tag_keeps_expenses_and_drops_the_tag(api_a: AsyncClient) -> None:
    band = await tag(api_a, "Band")
    trip = await tag(api_a, "Trip")
    one = await create(api_a, tag_ids=[band["id"], trip["id"]])
    two = await create(api_a, tag_ids=[band["id"]])

    assert (await api_a.delete(f"{TAGS}/{band['id']}")).status_code == 204

    assert (await api_a.get(f"{URL}/{one['id']}")).json()["tags"] == refs(trip)
    assert (await api_a.get(f"{URL}/{two['id']}")).json()["tags"] == []


async def test_deleting_an_expense_leaves_the_tag(api_a: AsyncClient) -> None:
    band = await tag(api_a, "Band")
    expense = await create(api_a, tag_ids=[band["id"]])

    assert (await api_a.delete(f"{URL}/{expense['id']}")).status_code == 204

    assert [t["id"] for t in (await api_a.get(TAGS)).json()] == [band["id"]]


async def test_list_filters_by_tag_id(api_a: AsyncClient) -> None:
    band = await tag(api_a, "Band")
    trip = await tag(api_a, "Trip")
    tagged = await create(api_a, tag_ids=[band["id"], trip["id"]])
    await create(api_a, tag_ids=[trip["id"]])
    await create(api_a)

    body = (await api_a.get(URL, params={"tag_id": band["id"]})).json()

    assert [i["id"] for i in body["items"]] == [tagged["id"]]
    assert body["total"] == 1
    assert len(body["items"][0]["tags"]) == 2


async def test_tag_filter_combines_with_other_filters_using_and(api_a: AsyncClient) -> None:
    band = await tag(api_a, "Band")
    hit = await create(api_a, tag_ids=[band["id"]], date="2026-11-10", currency="EUR")
    await create(api_a, tag_ids=[band["id"]], date="2026-11-10", currency="PLN")
    await create(api_a, tag_ids=[band["id"]], date="2026-01-10", currency="EUR")
    await create(api_a, date="2026-11-10", currency="EUR")

    params = {"tag_id": band["id"], "currency": "eur", "start_date": "2026-11-01"}
    body = (await api_a.get(URL, params=params)).json()

    assert [i["id"] for i in body["items"]] == [hit["id"]]
    assert body["total"] == 1


async def test_filtering_by_another_users_tag_returns_nothing(
    api_a: AsyncClient, api_b: AsyncClient
) -> None:
    theirs = await tag(api_b, "Theirs")
    await create(api_b, tag_ids=[theirs["id"]])
    await create(api_a)

    response = await api_a.get(URL, params={"tag_id": theirs["id"]})

    assert response.status_code == 200
    assert response.json()["items"] == []
    assert response.json()["total"] == 0
