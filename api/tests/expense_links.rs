//! Expenses linked to Categories and Tags (ports of `test_expense_category_api.py` and
//! `test_expense_tags_api.py`). The filters by `category_id` and `tag_id` belong to #62.
mod common;

use axum::http::StatusCode;
use common::{app_for, delete, get, patch, post};
use serde_json::{Value, json};
use sqlx::PgPool;
use uuid::Uuid;

const URL: &str = "/api/v1/expenses";
const CATEGORIES: &str = "/api/v1/categories";
const TAGS: &str = "/api/v1/tags";

fn two_users(pool: PgPool) -> (axum::Router, axum::Router) {
    (
        app_for(pool.clone(), "a@example.com"),
        app_for(pool, "b@example.com"),
    )
}

async fn create(app: &axum::Router, overrides: Value) -> Value {
    let mut body = json!({"amount": "25.00", "date": "2026-11-23"});
    for (key, value) in overrides.as_object().unwrap() {
        body[key] = value.clone();
    }
    let reply = post(app, URL, body).await;
    assert_eq!(reply.status, StatusCode::CREATED, "{:?}", reply.json());
    reply.json()
}

fn uri(expense: &Value) -> String {
    format!("{URL}/{}", expense["id"].as_str().unwrap())
}

async fn global_category(app: &axum::Router, name: &str) -> String {
    let items = get(app, CATEGORIES).await.json();
    let item = items
        .as_array()
        .unwrap()
        .iter()
        .find(|item| item["name"] == name)
        .unwrap();
    item["id"].as_str().unwrap().to_owned()
}

async fn own_category(app: &axum::Router, name: &str) -> String {
    let reply = post(app, CATEGORIES, json!({"name": name})).await;
    assert_eq!(reply.status, StatusCode::CREATED, "{:?}", reply.json());
    reply.json()["id"].as_str().unwrap().to_owned()
}

async fn tag(app: &axum::Router, name: &str) -> Value {
    let reply = post(app, TAGS, json!({"name": name})).await;
    assert_eq!(reply.status, StatusCode::CREATED, "{:?}", reply.json());
    reply.json()
}

/// How an Expense shows its Tags: `{id, name}`.
fn refs(tags: &[&Value]) -> Value {
    Value::Array(
        tags.iter()
            .map(|t| json!({"id": t["id"], "name": t["name"]}))
            .collect(),
    )
}

fn unprocessable() -> Value {
    json!("unprocessable_entity")
}

// --- categories ---

#[sqlx::test]
async fn an_expense_without_a_category_has_null_category_id(pool: PgPool) {
    let (a, _) = two_users(pool);

    assert_eq!(create(&a, json!({})).await["category_id"], Value::Null);
}

#[sqlx::test]
async fn create_with_a_global_or_own_category_shows_category_id(pool: PgPool) {
    let (a, _) = two_users(pool);
    let groceries = global_category(&a, "Groceries").await;
    let vinyl = own_category(&a, "Vinyl").await;

    let first = create(&a, json!({"category_id": groceries})).await;
    let second = create(&a, json!({"category_id": vinyl})).await;

    assert_eq!(first["category_id"], groceries);
    assert_eq!(second["category_id"], vinyl);
    assert_eq!(get(&a, &uri(&second)).await.json()["category_id"], vinyl);
}

#[sqlx::test]
async fn patch_changes_keeps_and_removes_the_category(pool: PgPool) {
    let (a, _) = two_users(pool);
    let groceries = global_category(&a, "Groceries").await;
    let transport = global_category(&a, "Transport").await;
    let expense = create(&a, json!({"category_id": groceries})).await;
    let url = uri(&expense);

    let changed = patch(&a, &url, json!({"category_id": transport}))
        .await
        .json();
    let untouched = patch(&a, &url, json!({"description": "x"})).await.json();
    let removed = patch(&a, &url, json!({"category_id": null})).await.json();

    assert_eq!(changed["category_id"], transport);
    assert_eq!(untouched["category_id"], transport);
    assert_eq!(removed["category_id"], Value::Null);
}

#[sqlx::test]
async fn an_unknown_or_foreign_category_is_422_with_detail_and_code(pool: PgPool) {
    let (a, b) = two_users(pool);
    let foreign = own_category(&b, "Secret").await;
    let expense = create(&a, json!({})).await;

    for bad in [Uuid::new_v4().to_string(), foreign] {
        let body = json!({"amount": "1", "date": "2026-11-23", "category_id": bad});
        let reply = post(&a, URL, body).await;
        assert_eq!(reply.status, StatusCode::UNPROCESSABLE_ENTITY);
        assert_eq!(reply.json()["code"], unprocessable());
        assert_eq!(reply.json()["detail"], "Unknown category_id");

        let reply = patch(&a, &uri(&expense), json!({"category_id": bad})).await;
        assert_eq!(reply.status, StatusCode::UNPROCESSABLE_ENTITY);
        assert_eq!(reply.json()["code"], unprocessable());
        assert_eq!(reply.json()["detail"], "Unknown category_id");
    }
    assert_eq!(get(&a, URL).await.json()["total"], 1);
}

#[sqlx::test]
async fn a_malformed_category_id_is_422_in_the_validation_list(pool: PgPool) {
    let (a, _) = two_users(pool);

    let reply = post(
        &a,
        URL,
        json!({"amount": "1", "date": "2026-11-23", "category_id": "x"}),
    )
    .await;

    assert_eq!(reply.status, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(
        reply.json()["detail"][0]["loc"],
        json!(["body", "category_id"])
    );
}

#[sqlx::test]
async fn deleting_a_category_keeps_its_expenses_with_null_category(pool: PgPool) {
    let (a, _) = two_users(pool);
    let vinyl = own_category(&a, "Vinyl").await;
    let expense = create(&a, json!({"category_id": vinyl})).await;

    let reply = delete(&a, &format!("{CATEGORIES}/{vinyl}")).await;
    assert_eq!(reply.status, StatusCode::NO_CONTENT);

    let fetched = get(&a, &uri(&expense)).await;
    assert_eq!(fetched.status, StatusCode::OK);
    assert_eq!(fetched.json()["category_id"], Value::Null);
}

// --- tags ---

#[sqlx::test]
async fn create_with_tag_ids_returns_tags_by_name(pool: PgPool) {
    let (a, _) = two_users(pool);
    let trip = tag(&a, "Trip").await;
    let band = tag(&a, "Band").await;

    let expense = create(&a, json!({"tag_ids": [trip["id"], band["id"]]})).await;

    assert_eq!(expense["tags"], refs(&[&band, &trip]));
    assert_eq!(
        get(&a, &uri(&expense)).await.json()["tags"],
        expense["tags"]
    );
}

#[sqlx::test]
async fn an_expense_without_tags_has_empty_tags(pool: PgPool) {
    let (a, _) = two_users(pool);

    assert_eq!(create(&a, json!({})).await["tags"], json!([]));
}

#[sqlx::test]
async fn the_list_carries_each_expenses_own_tags(pool: PgPool) {
    let (a, _) = two_users(pool);
    let band = tag(&a, "Band").await;
    let trip = tag(&a, "Trip").await;
    let one = create(
        &a,
        json!({"tag_ids": [band["id"], trip["id"]], "date": "2026-11-02"}),
    )
    .await;
    let two = create(&a, json!({"tag_ids": [trip["id"]], "date": "2026-11-01"})).await;
    let three = create(&a, json!({"date": "2026-10-01"})).await;

    let items = get(&a, URL).await.json()["items"].clone();

    assert_eq!(items[0]["id"], one["id"]);
    assert_eq!(items[0]["tags"], refs(&[&band, &trip]));
    assert_eq!(items[1]["id"], two["id"]);
    assert_eq!(items[1]["tags"], refs(&[&trip]));
    assert_eq!(items[2]["id"], three["id"]);
    assert_eq!(items[2]["tags"], json!([]));
}

#[sqlx::test]
async fn patch_tag_ids_replaces_the_whole_set(pool: PgPool) {
    let (a, _) = two_users(pool);
    let band = tag(&a, "Band").await;
    let trip = tag(&a, "Trip").await;
    let expense = create(&a, json!({"tag_ids": [band["id"]]})).await;

    let reply = patch(&a, &uri(&expense), json!({"tag_ids": [trip["id"]]})).await;

    assert_eq!(reply.status, StatusCode::OK);
    assert_eq!(reply.json()["tags"], refs(&[&trip]));
}

#[sqlx::test]
async fn patch_empty_tag_ids_clears_tags(pool: PgPool) {
    let (a, _) = two_users(pool);
    let band = tag(&a, "Band").await;
    let expense = create(&a, json!({"tag_ids": [band["id"]]})).await;

    let reply = patch(&a, &uri(&expense), json!({"tag_ids": []})).await;

    assert_eq!(reply.json()["tags"], json!([]));
}

#[sqlx::test]
async fn patch_without_tag_ids_leaves_tags_unchanged(pool: PgPool) {
    let (a, _) = two_users(pool);
    let band = tag(&a, "Band").await;
    let expense = create(&a, json!({"tag_ids": [band["id"]]})).await;

    let reply = patch(&a, &uri(&expense), json!({"description": "x"})).await;

    assert_eq!(reply.json()["tags"], refs(&[&band]));
}

#[sqlx::test]
async fn patch_null_or_malformed_tag_ids_is_422_in_the_validation_list(pool: PgPool) {
    let (a, _) = two_users(pool);
    let expense = create(&a, json!({})).await;

    for bad in [json!(null), json!(["not-a-uuid"])] {
        let reply = patch(&a, &uri(&expense), json!({"tag_ids": bad})).await;
        assert_eq!(reply.status, StatusCode::UNPROCESSABLE_ENTITY, "{bad}");
        assert_eq!(reply.json()["detail"][0]["loc"][1], "tag_ids");
    }
}

#[sqlx::test]
async fn duplicate_tag_ids_are_accepted_once(pool: PgPool) {
    let (a, _) = two_users(pool);
    let band = tag(&a, "Band").await;

    let expense = create(&a, json!({"tag_ids": [band["id"], band["id"]]})).await;

    assert_eq!(expense["tags"], refs(&[&band]));
}

#[sqlx::test]
async fn an_unknown_tag_id_is_422_with_detail_and_code(pool: PgPool) {
    let (a, _) = two_users(pool);
    let unknown = json!([Uuid::new_v4()]);
    let expense = create(&a, json!({})).await;

    let created = post(
        &a,
        URL,
        json!({"amount": "1.00", "date": "2026-11-23", "tag_ids": unknown}),
    )
    .await;
    let patched = patch(&a, &uri(&expense), json!({"tag_ids": unknown})).await;

    for reply in [created, patched] {
        assert_eq!(reply.status, StatusCode::UNPROCESSABLE_ENTITY);
        assert_eq!(reply.json()["code"], unprocessable());
        assert_eq!(reply.json()["detail"], "Unknown tag_ids");
    }
}

#[sqlx::test]
async fn a_foreign_tag_id_is_422_and_changes_nothing(pool: PgPool) {
    let (a, b) = two_users(pool);
    let theirs = tag(&b, "Theirs").await;
    let mine = tag(&a, "Mine").await;
    let expense = create(&a, json!({"tag_ids": [mine["id"]]})).await;
    let body = json!({"amount": "1.00", "date": "2026-11-23", "tag_ids": [theirs["id"]]});

    let created = post(&a, URL, body).await;
    let patched = patch(
        &a,
        &uri(&expense),
        json!({"tag_ids": [mine["id"], theirs["id"]], "description": "x"}),
    )
    .await;

    assert_eq!(created.status, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(patched.status, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(patched.json()["code"], unprocessable());
    let fetched = get(&a, &uri(&expense)).await.json();
    assert_eq!(fetched["tags"], refs(&[&mine]));
    assert_eq!(fetched["description"], Value::Null, "the patch rolled back");
    assert_eq!(get(&a, URL).await.json()["total"], 1);
}

#[sqlx::test]
async fn a_bad_category_in_a_patch_rolls_back_the_tags_too(pool: PgPool) {
    let (a, _) = two_users(pool);
    let band = tag(&a, "Band").await;
    let expense = create(&a, json!({})).await;

    let reply = patch(
        &a,
        &uri(&expense),
        json!({"tag_ids": [band["id"]], "category_id": Uuid::new_v4()}),
    )
    .await;

    assert_eq!(reply.status, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(get(&a, &uri(&expense)).await.json()["tags"], json!([]));
}

#[sqlx::test]
async fn deleting_a_tag_keeps_expenses_and_drops_the_tag(pool: PgPool) {
    let (a, _) = two_users(pool);
    let band = tag(&a, "Band").await;
    let trip = tag(&a, "Trip").await;
    let one = create(&a, json!({"tag_ids": [band["id"], trip["id"]]})).await;
    let two = create(&a, json!({"tag_ids": [band["id"]]})).await;

    let reply = delete(&a, &format!("{TAGS}/{}", band["id"].as_str().unwrap())).await;
    assert_eq!(reply.status, StatusCode::NO_CONTENT);

    assert_eq!(get(&a, &uri(&one)).await.json()["tags"], refs(&[&trip]));
    assert_eq!(get(&a, &uri(&two)).await.json()["tags"], json!([]));
}

#[sqlx::test]
async fn deleting_an_expense_leaves_the_tag(pool: PgPool) {
    let (a, _) = two_users(pool);
    let band = tag(&a, "Band").await;
    let expense = create(&a, json!({"tag_ids": [band["id"]]})).await;

    assert_eq!(
        delete(&a, &uri(&expense)).await.status,
        StatusCode::NO_CONTENT
    );

    let tags = get(&a, TAGS).await.json();
    assert_eq!(tags.as_array().unwrap().len(), 1);
    assert_eq!(tags[0]["id"], band["id"]);
}

#[sqlx::test]
async fn patching_a_foreign_expense_is_404_even_with_a_bad_link(pool: PgPool) {
    let (a, b) = two_users(pool);
    let theirs = create(&b, json!({})).await;

    let bad_category = patch(&a, &uri(&theirs), json!({"category_id": Uuid::new_v4()})).await;
    let bad_tags = patch(&a, &uri(&theirs), json!({"tag_ids": [Uuid::new_v4()]})).await;

    assert_eq!(bad_category.status, StatusCode::NOT_FOUND);
    assert_eq!(bad_tags.status, StatusCode::NOT_FOUND);
    assert_eq!(bad_tags.json()["code"], "not_found");
}
