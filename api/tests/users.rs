mod common;

use axum::http::StatusCode;
use common::{app_for, get, post};
use serde_json::json;
use sqlx::PgPool;

#[sqlx::test]
async fn dev_user_is_created_once_and_stored_lowercase(pool: PgPool) {
    let app = app_for(pool.clone(), "Dev.Tester@Example.COM");

    assert_eq!(get(&app, "/api/v1/tags").await.status, StatusCode::OK);
    assert_eq!(get(&app, "/api/v1/tags").await.status, StatusCode::OK);

    let emails: Vec<String> = sqlx::query_scalar!("SELECT email FROM users")
        .fetch_all(&pool)
        .await
        .unwrap();
    assert_eq!(emails, ["dev.tester@example.com"]);
}

#[sqlx::test]
async fn the_same_email_in_another_case_is_the_same_user(pool: PgPool) {
    let upper = app_for(pool.clone(), "Solo@Example.com");
    let lower = app_for(pool, "solo@example.com");
    post(&upper, "/api/v1/tags", json!({"name": "Band"})).await;

    let reply = get(&lower, "/api/v1/tags").await;

    assert_eq!(reply.json().as_array().unwrap().len(), 1);
}

#[sqlx::test]
async fn requests_act_as_the_dev_user_on_the_first_call(pool: PgPool) {
    let app = app_for(pool.clone(), "solo@example.com");

    let reply = post(&app, "/api/v1/tags", json!({"name": "Band"})).await;

    assert_eq!(reply.status, StatusCode::CREATED);
    let owner = sqlx::query_scalar!("SELECT u.email FROM users u JOIN tags t ON t.user_id = u.id")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(owner, "solo@example.com");
}
