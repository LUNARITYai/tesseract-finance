from httpx import AsyncClient

URL = "/api/v1/categories"
GLOBAL_COUNT = 7


async def create_category(client: AsyncClient, name: str) -> dict:
    response = await client.post(URL, json={"name": name})
    assert response.status_code == 201, response.text
    return response.json()


async def global_id(client: AsyncClient, name: str) -> str:
    items = (await client.get(URL)).json()
    return next(item["id"] for item in items if item["name"] == name)


async def test_create_returns_a_non_global_category_visible_in_the_list(
    api_a: AsyncClient,
) -> None:
    created = await create_category(api_a, "Vinyl")

    assert created["name"] == "Vinyl"
    assert created["is_global"] is False
    items = (await api_a.get(URL)).json()
    assert created in items
    assert len(items) == GLOBAL_COUNT + 1


async def test_create_with_a_global_name_ignoring_case_returns_409(api_a: AsyncClient) -> None:
    response = await api_a.post(URL, json={"name": "gROCERIES"})

    assert response.status_code == 409


async def test_create_with_an_own_name_ignoring_case_returns_409(api_a: AsyncClient) -> None:
    await create_category(api_a, "Vinyl")

    response = await api_a.post(URL, json={"name": "vinyl"})

    assert response.status_code == 409


async def test_users_may_share_a_category_name(api_a: AsyncClient, api_b: AsyncClient) -> None:
    await create_category(api_a, "Vinyl")

    assert (await api_b.post(URL, json={"name": "Vinyl"})).status_code == 201


async def test_rename_updates_the_category(api_a: AsyncClient) -> None:
    created = await create_category(api_a, "Vinyl")

    response = await api_a.patch(f"{URL}/{created['id']}", json={"name": "Records"})

    assert response.status_code == 200
    assert response.json() == {**created, "name": "Records"}
    assert response.json() in (await api_a.get(URL)).json()


async def test_rename_to_its_own_name_in_another_case_is_allowed(api_a: AsyncClient) -> None:
    created = await create_category(api_a, "Vinyl")

    response = await api_a.patch(f"{URL}/{created['id']}", json={"name": "VINYL"})

    assert response.status_code == 200
    assert response.json()["name"] == "VINYL"


async def test_rename_into_another_own_category_returns_409(api_a: AsyncClient) -> None:
    await create_category(api_a, "Vinyl")
    other = await create_category(api_a, "Books")

    response = await api_a.patch(f"{URL}/{other['id']}", json={"name": "vINYL"})

    assert response.status_code == 409


async def test_rename_into_a_global_name_returns_409(api_a: AsyncClient) -> None:
    created = await create_category(api_a, "Vinyl")

    response = await api_a.patch(f"{URL}/{created['id']}", json={"name": "transport"})

    assert response.status_code == 409


async def test_delete_removes_the_category(api_a: AsyncClient) -> None:
    created = await create_category(api_a, "Vinyl")

    response = await api_a.delete(f"{URL}/{created['id']}")

    assert response.status_code == 204
    assert created not in (await api_a.get(URL)).json()


async def test_patch_and_delete_of_a_global_category_return_403(api_a: AsyncClient) -> None:
    gid = await global_id(api_a, "Groceries")

    assert (await api_a.patch(f"{URL}/{gid}", json={"name": "Food"})).status_code == 403
    assert (await api_a.delete(f"{URL}/{gid}")).status_code == 403


async def test_another_users_category_is_absent_and_returns_404(
    api_a: AsyncClient, api_b: AsyncClient
) -> None:
    created = await create_category(api_a, "Vinyl")

    assert created not in (await api_b.get(URL)).json()
    assert (await api_b.patch(f"{URL}/{created['id']}", json={"name": "X"})).status_code == 404
    assert (await api_b.delete(f"{URL}/{created['id']}")).status_code == 404
    assert created in (await api_a.get(URL)).json()


async def test_blank_name_is_rejected(api_a: AsyncClient) -> None:
    assert (await api_a.post(URL, json={"name": "  "})).status_code == 422
