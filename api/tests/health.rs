mod common;

use axum::http::StatusCode;
use common::{app, get};
use serde_json::json;
use sqlx::PgPool;

#[sqlx::test]
async fn health_reports_ok_when_db_answers(pool: PgPool) {
    let reply = get(&app(pool), "/health").await;

    assert_eq!(reply.status, StatusCode::OK);
    assert_eq!(reply.json(), json!({"status": "ok", "db": "ok"}));
}

#[sqlx::test]
async fn unknown_route_uses_error_shape(pool: PgPool) {
    let reply = get(&app(pool), "/nope").await;

    assert_eq!(reply.status, StatusCode::NOT_FOUND);
    assert_eq!(
        reply.json(),
        json!({"detail": "Not Found", "code": "not_found"})
    );
}

#[sqlx::test]
async fn docs_serve_the_openapi_with_health(pool: PgPool) {
    let app = app(pool);

    let ui = get(&app, "/docs/").await;
    assert_eq!(ui.status, StatusCode::OK);

    let spec = get(&app, "/openapi.json").await;
    assert_eq!(spec.status, StatusCode::OK);
    assert!(spec.json()["paths"]["/health"]["get"].is_object());
}

#[sqlx::test]
async fn wrong_method_uses_error_shape(pool: PgPool) {
    let app = app(pool);

    let on_route = common::send(&app, axum::http::Method::PUT, "/api/v1/tags", None).await;
    let on_health = common::post(&app, "/health", json!({})).await;

    for reply in [on_route, on_health] {
        assert_eq!(reply.status, StatusCode::METHOD_NOT_ALLOWED);
        assert_eq!(
            reply.json(),
            json!({"detail": "Method Not Allowed", "code": "method_not_allowed"})
        );
    }
}
