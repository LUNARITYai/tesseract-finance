mod common;

use axum::http::{Method, StatusCode};
use common::{app_for, delete, get, patch, post, send_raw};
use serde_json::{Value, json};
use sqlx::PgPool;
use uuid::Uuid;

const URL: &str = "/api/v1/tags";

fn two_users(pool: PgPool) -> (axum::Router, axum::Router) {
    (
        app_for(pool.clone(), "a@example.com"),
        app_for(pool, "b@example.com"),
    )
}

async fn create(app: &axum::Router, name: &str) -> Value {
    let reply = post(app, URL, json!({"name": name})).await;
    assert_eq!(reply.status, StatusCode::CREATED, "{:?}", reply.json());
    reply.json()
}

fn names(list: &Value) -> Vec<&str> {
    list.as_array()
        .unwrap()
        .iter()
        .map(|t| t["name"].as_str().unwrap())
        .collect()
}

#[sqlx::test]
async fn create_returns_the_tag(pool: PgPool) {
    let (a, _) = two_users(pool);

    let reply = post(&a, URL, json!({"name": "Trip"})).await;

    assert_eq!(reply.status, StatusCode::CREATED);
    let body = reply.json();
    assert_eq!(body["name"], "Trip");
    Uuid::parse_str(body["id"].as_str().unwrap()).unwrap();
    assert!(body["created_at"].is_string());
}

#[sqlx::test]
async fn names_are_trimmed(pool: PgPool) {
    let (a, _) = two_users(pool);

    assert_eq!(create(&a, "  Trip ").await["name"], "Trip");
    let reply = post(&a, URL, json!({"name": "   "})).await;
    assert_eq!(reply.status, StatusCode::UNPROCESSABLE_ENTITY);
}

#[sqlx::test]
async fn list_returns_only_own_tags_ordered_by_name(pool: PgPool) {
    let (a, b) = two_users(pool);
    create(&a, "beta").await;
    create(&a, "Alpha").await;
    create(&b, "Theirs").await;

    let reply = get(&a, URL).await;

    assert_eq!(reply.status, StatusCode::OK);
    assert_eq!(names(&reply.json()), ["Alpha", "beta"]);
}

#[sqlx::test]
async fn rename_changes_the_name(pool: PgPool) {
    let (a, _) = two_users(pool);
    let tag = create(&a, "Bnad").await;

    let reply = patch(
        &a,
        &format!("{URL}/{}", tag["id"].as_str().unwrap()),
        json!({"name": "Band"}),
    )
    .await;

    assert_eq!(reply.status, StatusCode::OK);
    assert_eq!(reply.json(), {
        let mut renamed = tag.clone();
        renamed["name"] = json!("Band");
        renamed
    });
    assert_eq!(names(&get(&a, URL).await.json()), ["Band"]);
}

#[sqlx::test]
async fn delete_removes_the_tag(pool: PgPool) {
    let (a, _) = two_users(pool);
    let tag = create(&a, "Band").await;

    let reply = delete(&a, &format!("{URL}/{}", tag["id"].as_str().unwrap())).await;

    assert_eq!(reply.status, StatusCode::NO_CONTENT);
    assert!(reply.body.is_empty());
    assert_eq!(get(&a, URL).await.json(), json!([]));
}

#[sqlx::test]
async fn deleting_a_tag_removes_it_from_expenses(pool: PgPool) {
    let (a, _) = two_users(pool.clone());
    let tag = create(&a, "Band").await;
    let tag_id: Uuid = tag["id"].as_str().unwrap().parse().unwrap();
    // Expenses have no endpoint yet (a later ticket): insert one by hand.
    let user_id = sqlx::query_scalar!("SELECT id FROM users")
        .fetch_one(&pool)
        .await
        .unwrap();
    let expense_id = Uuid::new_v4();
    sqlx::query!(
        "INSERT INTO expenses (id, user_id, amount, currency, date) VALUES ($1, $2, 5, 'PLN', '2026-11-23')",
        expense_id,
        user_id
    )
    .execute(&pool)
    .await
    .unwrap();
    sqlx::query!(
        "INSERT INTO expense_tags (expense_id, tag_id) VALUES ($1, $2)",
        expense_id,
        tag_id
    )
    .execute(&pool)
    .await
    .unwrap();

    delete(&a, &format!("{URL}/{tag_id}")).await;

    let left = sqlx::query_scalar!("SELECT count(*) AS \"n!\" FROM expense_tags")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(left, 0);
}

#[sqlx::test]
async fn create_rejects_a_name_differing_only_in_case(pool: PgPool) {
    let (a, _) = two_users(pool);
    create(&a, "Band").await;

    let reply = post(&a, URL, json!({"name": "band"})).await;

    assert_eq!(reply.status, StatusCode::CONFLICT);
    assert_eq!(
        reply.json(),
        json!({"detail": "A tag with this name already exists", "code": "conflict"})
    );
}

#[sqlx::test]
async fn rename_to_a_name_differing_only_in_case_is_rejected(pool: PgPool) {
    let (a, _) = two_users(pool);
    create(&a, "Band").await;
    let other = create(&a, "Trip").await;

    let reply = patch(
        &a,
        &format!("{URL}/{}", other["id"].as_str().unwrap()),
        json!({"name": "BAND"}),
    )
    .await;

    assert_eq!(reply.status, StatusCode::CONFLICT);
    assert_eq!(reply.json()["code"], "conflict");
}

#[sqlx::test]
async fn rename_to_own_name_in_another_case_is_allowed(pool: PgPool) {
    let (a, _) = two_users(pool);
    let tag = create(&a, "band").await;

    let reply = patch(
        &a,
        &format!("{URL}/{}", tag["id"].as_str().unwrap()),
        json!({"name": "Band"}),
    )
    .await;

    assert_eq!(reply.status, StatusCode::OK);
    assert_eq!(reply.json()["name"], "Band");
}

#[sqlx::test]
async fn two_users_can_share_a_tag_name(pool: PgPool) {
    let (a, b) = two_users(pool);
    create(&a, "Band").await;

    let reply = post(&b, URL, json!({"name": "Band"})).await;

    assert_eq!(reply.status, StatusCode::CREATED);
}

#[sqlx::test]
async fn another_users_tag_is_not_found_on_patch_and_delete(pool: PgPool) {
    let (a, b) = two_users(pool);
    let tag = create(&a, "Band").await;
    let uri = format!("{URL}/{}", tag["id"].as_str().unwrap());
    let not_found = json!({"detail": "Tag not found", "code": "not_found"});

    let renamed = patch(&b, &uri, json!({"name": "Stolen"})).await;
    let deleted = delete(&b, &uri).await;

    assert_eq!(renamed.status, StatusCode::NOT_FOUND);
    assert_eq!(renamed.json(), not_found);
    assert_eq!(deleted.status, StatusCode::NOT_FOUND);
    assert_eq!(deleted.json(), not_found);
    assert_eq!(names(&get(&a, URL).await.json()), ["Band"]);
}

#[sqlx::test]
async fn unknown_tag_is_not_found(pool: PgPool) {
    let (a, _) = two_users(pool);

    let reply = delete(&a, &format!("{URL}/{}", Uuid::new_v4())).await;

    assert_eq!(reply.status, StatusCode::NOT_FOUND);
}

#[sqlx::test]
async fn blank_or_overlong_names_are_rejected_with_the_list_shape(pool: PgPool) {
    let (a, _) = two_users(pool);

    for name in ["".to_owned(), "x".repeat(51)] {
        let reply = post(&a, URL, json!({"name": name})).await;
        assert_eq!(reply.status, StatusCode::UNPROCESSABLE_ENTITY);
        let detail = &reply.json()["detail"];
        assert_eq!(detail[0]["loc"], json!(["body", "name"]));
        assert!(detail[0]["msg"].is_string());
        assert!(detail[0]["type"].is_string());
    }
    assert!(
        post(&a, URL, json!({"name": "x".repeat(50)}))
            .await
            .status
            .is_success()
    );
}

#[sqlx::test]
async fn a_missing_name_is_rejected(pool: PgPool) {
    let (a, _) = two_users(pool);

    let reply = post(&a, URL, json!({})).await;

    assert_eq!(reply.status, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(reply.json()["detail"][0]["loc"], json!(["body", "name"]));
}

#[sqlx::test]
async fn an_unknown_field_is_rejected(pool: PgPool) {
    let (a, _) = two_users(pool);
    let tag = create(&a, "Band").await;

    let created = post(&a, URL, json!({"name": "Trip", "colour": "red"})).await;
    let renamed = patch(
        &a,
        &format!("{URL}/{}", tag["id"].as_str().unwrap()),
        json!({"name": "X", "colour": "red"}),
    )
    .await;

    for reply in [created, renamed] {
        assert_eq!(reply.status, StatusCode::UNPROCESSABLE_ENTITY);
        assert_eq!(reply.json()["detail"][0]["loc"], json!(["body", "colour"]));
    }
}

#[sqlx::test]
async fn a_body_that_is_not_json_is_rejected(pool: PgPool) {
    let (a, _) = two_users(pool);

    let reply = send_raw(&a, Method::POST, URL, "{nope").await;

    assert_eq!(reply.status, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(reply.json()["detail"][0]["loc"], json!(["body"]));
}

#[sqlx::test]
async fn a_wrongly_typed_name_is_rejected(pool: PgPool) {
    let (a, _) = two_users(pool);

    let reply = post(&a, URL, json!({"name": 5})).await;

    assert_eq!(reply.status, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(reply.json()["detail"][0]["loc"], json!(["body", "name"]));
}

#[sqlx::test]
async fn a_malformed_id_is_rejected_on_the_path(pool: PgPool) {
    let (a, _) = two_users(pool);

    let patched = patch(&a, &format!("{URL}/not-a-uuid"), json!({"name": "X"})).await;
    let deleted = delete(&a, &format!("{URL}/not-a-uuid")).await;

    for reply in [patched, deleted] {
        assert_eq!(reply.status, StatusCode::UNPROCESSABLE_ENTITY);
        assert_eq!(reply.json()["detail"][0]["loc"], json!(["path", "tag_id"]));
    }
}

#[sqlx::test]
async fn the_tag_endpoints_are_in_the_openapi(pool: PgPool) {
    let (a, _) = two_users(pool);

    let spec = get(&a, "/openapi.json").await.json();

    assert!(spec["paths"]["/api/v1/tags"]["get"].is_object());
    assert!(spec["paths"]["/api/v1/tags"]["post"].is_object());
    assert!(spec["paths"]["/api/v1/tags/{tag_id}"]["patch"].is_object());
    assert!(spec["paths"]["/api/v1/tags/{tag_id}"]["delete"].is_object());
}
