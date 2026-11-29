import uuid

from httpx import AsyncClient

URL = "/api/v1/tags"
NOT_FOUND = {"detail": "Tag not found", "code": "not_found"}


async def create(api: AsyncClient, name: str = "Band") -> dict:
    response = await api.post(URL, json={"name": name})
    assert response.status_code == 201, response.text
    return response.json()


async def test_create_returns_the_tag(api_a: AsyncClient) -> None:
    response = await api_a.post(URL, json={"name": "Trip"})

    assert response.status_code == 201
    body = response.json()
    assert body["name"] == "Trip"
    uuid.UUID(body["id"])


async def test_list_returns_only_own_tags(api_a: AsyncClient, api_b: AsyncClient) -> None:
    mine = await create(api_a, "Mine")
    await create(api_b, "Theirs")

    response = await api_a.get(URL)

    assert response.status_code == 200
    assert [t["id"] for t in response.json()] == [mine["id"]]


async def test_rename_changes_the_name(api_a: AsyncClient) -> None:
    tag = await create(api_a, "Bnad")

    response = await api_a.patch(f"{URL}/{tag['id']}", json={"name": "Band"})

    assert response.status_code == 200
    assert response.json() == {**tag, "name": "Band"}
    assert [t["name"] for t in (await api_a.get(URL)).json()] == ["Band"]


async def test_delete_removes_the_tag(api_a: AsyncClient) -> None:
    tag = await create(api_a)

    response = await api_a.delete(f"{URL}/{tag['id']}")

    assert response.status_code == 204
    assert (await api_a.get(URL)).json() == []


async def test_create_rejects_a_name_differing_only_in_case(api_a: AsyncClient) -> None:
    await create(api_a, "Band")

    response = await api_a.post(URL, json={"name": "band"})

    assert response.status_code == 409


async def test_rename_to_a_name_differing_only_in_case_is_rejected(api_a: AsyncClient) -> None:
    await create(api_a, "Band")
    other = await create(api_a, "Trip")

    response = await api_a.patch(f"{URL}/{other['id']}", json={"name": "BAND"})

    assert response.status_code == 409


async def test_rename_to_own_name_in_another_case_is_allowed(api_a: AsyncClient) -> None:
    tag = await create(api_a, "band")

    response = await api_a.patch(f"{URL}/{tag['id']}", json={"name": "Band"})

    assert response.status_code == 200
    assert response.json()["name"] == "Band"


async def test_two_users_can_share_a_tag_name(api_a: AsyncClient, api_b: AsyncClient) -> None:
    await create(api_a, "Band")

    response = await api_b.post(URL, json={"name": "Band"})

    assert response.status_code == 201


async def test_another_users_tag_is_not_found_on_patch(
    api_a: AsyncClient, api_b: AsyncClient
) -> None:
    tag = await create(api_a)

    response = await api_b.patch(f"{URL}/{tag['id']}", json={"name": "Stolen"})

    assert response.status_code == 404
    assert response.json() == NOT_FOUND
    assert (await api_a.get(URL)).json()[0]["name"] == "Band"


async def test_another_users_tag_is_not_found_on_delete(
    api_a: AsyncClient, api_b: AsyncClient
) -> None:
    tag = await create(api_a)

    response = await api_b.delete(f"{URL}/{tag['id']}")

    assert response.status_code == 404
    assert response.json() == NOT_FOUND
    assert len((await api_a.get(URL)).json()) == 1


async def test_unknown_tag_is_not_found(api_a: AsyncClient) -> None:
    response = await api_a.delete(f"{URL}/{uuid.uuid4()}")

    assert response.status_code == 404


async def test_blank_or_overlong_names_are_rejected(api_a: AsyncClient) -> None:
    assert (await api_a.post(URL, json={"name": ""})).status_code == 422
    assert (await api_a.post(URL, json={"name": "x" * 51})).status_code == 422
