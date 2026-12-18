//! Filters of the Expense list (ports of `test_expense_filters_api.py` and the filter cases of
//! `test_expense_category_api.py` and `test_expense_tags_api.py`).
mod common;

use axum::http::StatusCode;
use common::{app_for, get, post};
use serde_json::{Value, json};
use sqlx::PgPool;

const URL: &str = "/api/v1/expenses";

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

async fn list(app: &axum::Router, query: &str) -> Value {
    let reply = get(app, &format!("{URL}?{query}")).await;
    assert_eq!(reply.status, StatusCode::OK, "{query}: {:?}", reply.json());
    reply.json()
}

fn days(body: &Value) -> Vec<String> {
    let mut days: Vec<String> = body["items"]
        .as_array()
        .unwrap()
        .iter()
        .map(|i| i["date"].as_str().unwrap().to_owned())
        .collect();
    days.sort();
    days
}

fn descriptions(body: &Value) -> Vec<&str> {
    body["items"]
        .as_array()
        .unwrap()
        .iter()
        .map(|i| i["description"].as_str().unwrap())
        .collect()
}

fn ids(body: &Value) -> Vec<&str> {
    body["items"]
        .as_array()
        .unwrap()
        .iter()
        .map(|i| i["id"].as_str().unwrap())
        .collect()
}

async fn category_id(app: &axum::Router, name: &str, own: bool) -> String {
    if own {
        let reply = post(app, "/api/v1/categories", json!({"name": name})).await;
        return reply.json()["id"].as_str().unwrap().to_owned();
    }
    let items = get(app, "/api/v1/categories").await.json();
    let item = items
        .as_array()
        .unwrap()
        .iter()
        .find(|item| item["name"] == name)
        .unwrap();
    item["id"].as_str().unwrap().to_owned()
}

async fn tag(app: &axum::Router, name: &str) -> Value {
    let reply = post(app, "/api/v1/tags", json!({"name": name})).await;
    assert_eq!(reply.status, StatusCode::CREATED, "{:?}", reply.json());
    reply.json()
}

#[sqlx::test]
async fn filters_by_inclusive_date_range(pool: PgPool) {
    let (a, _) = two_users(pool);
    for day in [
        "2026-10-31",
        "2026-11-01",
        "2026-11-15",
        "2026-11-30",
        "2026-12-01",
    ] {
        create(&a, json!({"date": day})).await;
    }

    let both = list(&a, "start_date=2026-11-01&end_date=2026-11-30").await;
    let since = list(&a, "start_date=2026-11-30").await;
    let until = list(&a, "end_date=2026-11-01").await;

    assert_eq!(days(&both), ["2026-11-01", "2026-11-15", "2026-11-30"]);
    assert_eq!(days(&since), ["2026-11-30", "2026-12-01"]);
    assert_eq!(days(&until), ["2026-10-31", "2026-11-01"]);
}

#[sqlx::test]
async fn filters_by_planned_status(pool: PgPool) {
    let (a, _) = two_users(pool);
    create(&a, json!({"description": "plan", "is_planned": true})).await;
    create(&a, json!({"description": "real", "is_planned": false})).await;

    assert_eq!(descriptions(&list(&a, "is_planned=true").await), ["plan"]);
    assert_eq!(descriptions(&list(&a, "is_planned=false").await), ["real"]);
}

#[sqlx::test]
async fn filters_by_currency_case_insensitively(pool: PgPool) {
    let (a, _) = two_users(pool);
    create(&a, json!({"description": "zl", "currency": "PLN"})).await;
    create(&a, json!({"description": "eur", "currency": "EUR"})).await;

    assert_eq!(descriptions(&list(&a, "currency=pln").await), ["zl"]);
    assert_eq!(descriptions(&list(&a, "currency=EuR").await), ["eur"]);
}

#[sqlx::test]
async fn filters_by_category(pool: PgPool) {
    let (a, _) = two_users(pool);
    let groceries = category_id(&a, "Groceries", false).await;
    let transport = category_id(&a, "Transport", false).await;
    create(&a, json!({"description": "food", "category_id": groceries})).await;
    create(&a, json!({"description": "bus", "category_id": transport})).await;
    create(&a, json!({"description": "none"})).await;

    let body = list(&a, &format!("category_id={groceries}")).await;

    assert_eq!(descriptions(&body), ["food"]);
    assert_eq!(body["total"], 1);
}

#[sqlx::test]
async fn category_filter_combines_with_other_filters(pool: PgPool) {
    let (a, _) = two_users(pool);
    let groceries = category_id(&a, "Groceries", false).await;
    let transport = category_id(&a, "Transport", false).await;
    create(
        &a,
        json!({"description": "hit", "category_id": groceries, "currency": "EUR"}),
    )
    .await;
    create(
        &a,
        json!({"description": "wrong currency", "category_id": groceries, "currency": "PLN"}),
    )
    .await;
    create(
        &a,
        json!({"description": "wrong category", "category_id": transport, "currency": "EUR"}),
    )
    .await;
    create(&a, json!({"description": "none", "currency": "EUR"})).await;

    let body = list(&a, &format!("category_id={groceries}&currency=eur")).await;

    assert_eq!(descriptions(&body), ["hit"]);
    assert_eq!(body["total"], 1);
}

#[sqlx::test]
async fn filtering_by_another_users_category_returns_nothing(pool: PgPool) {
    let (a, b) = two_users(pool);
    let secret = category_id(&b, "Secret", true).await;
    create(&b, json!({"category_id": secret})).await;
    create(&a, json!({})).await;

    let body = list(&a, &format!("category_id={secret}")).await;

    assert_eq!(body["items"], json!([]));
    assert_eq!(body["total"], 0);
}

#[sqlx::test]
async fn filters_by_tag_and_still_shows_all_its_tags(pool: PgPool) {
    let (a, _) = two_users(pool);
    let band = tag(&a, "Band").await;
    let trip = tag(&a, "Trip").await;
    let tagged = create(&a, json!({"tag_ids": [band["id"], trip["id"]]})).await;
    create(&a, json!({"tag_ids": [trip["id"]]})).await;
    create(&a, json!({})).await;

    let body = list(&a, &format!("tag_id={}", band["id"].as_str().unwrap())).await;

    assert_eq!(ids(&body), [tagged["id"].as_str().unwrap()]);
    assert_eq!(body["total"], 1);
    assert_eq!(body["items"][0]["tags"].as_array().unwrap().len(), 2);
}

#[sqlx::test]
async fn tag_filter_combines_with_other_filters_using_and(pool: PgPool) {
    let (a, _) = two_users(pool);
    let band = tag(&a, "Band").await;
    let tags = json!([band["id"]]);
    let hit = create(
        &a,
        json!({"tag_ids": tags, "date": "2026-11-10", "currency": "EUR"}),
    )
    .await;
    create(
        &a,
        json!({"tag_ids": tags, "date": "2026-11-10", "currency": "PLN"}),
    )
    .await;
    create(
        &a,
        json!({"tag_ids": tags, "date": "2026-01-10", "currency": "EUR"}),
    )
    .await;
    create(&a, json!({"date": "2026-11-10", "currency": "EUR"})).await;

    let query = format!(
        "tag_id={}&currency=eur&start_date=2026-11-01",
        band["id"].as_str().unwrap()
    );
    let body = list(&a, &query).await;

    assert_eq!(ids(&body), [hit["id"].as_str().unwrap()]);
    assert_eq!(body["total"], 1);
}

#[sqlx::test]
async fn filtering_by_another_users_tag_returns_nothing(pool: PgPool) {
    let (a, b) = two_users(pool);
    let theirs = tag(&b, "Theirs").await;
    create(&b, json!({"tag_ids": [theirs["id"]]})).await;
    create(&a, json!({})).await;

    let body = list(&a, &format!("tag_id={}", theirs["id"].as_str().unwrap())).await;

    assert_eq!(body["items"], json!([]));
    assert_eq!(body["total"], 0);
}

#[sqlx::test]
async fn filters_combine_and_total_and_pagination_use_the_filtered_list(pool: PgPool) {
    let (a, _) = two_users(pool);
    for day in ["2026-11-01", "2026-11-02", "2026-11-03"] {
        create(
            &a,
            json!({"date": day, "currency": "EUR", "is_planned": true}),
        )
        .await;
    }
    create(
        &a,
        json!({"date": "2026-11-02", "currency": "PLN", "is_planned": true}),
    )
    .await;
    create(
        &a,
        json!({"date": "2026-11-02", "currency": "EUR", "is_planned": false}),
    )
    .await;

    let body = list(
        &a,
        "currency=eur&is_planned=true&start_date=2026-11-02&limit=1&offset=1",
    )
    .await;

    assert_eq!(body["total"], 2);
    assert_eq!(days(&body), ["2026-11-02"]);
}

#[sqlx::test]
async fn filters_never_expose_another_users_expenses(pool: PgPool) {
    let (a, b) = two_users(pool);
    create(
        &a,
        json!({"date": "2026-11-10", "currency": "EUR", "is_planned": true}),
    )
    .await;

    let body = list(
        &b,
        "currency=EUR&is_planned=true&start_date=2026-11-01&end_date=2026-11-30",
    )
    .await;

    assert_eq!(body["items"], json!([]));
    assert_eq!(body["total"], 0);
}

#[sqlx::test]
async fn invalid_filter_values_are_422_located_in_the_query(pool: PgPool) {
    let (a, _) = two_users(pool);

    for (query, field) in [
        ("start_date=nope", "start_date"),
        ("end_date=2026-13-01", "end_date"),
        ("is_planned=maybe", "is_planned"),
        ("currency=PLNX", "currency"),
        ("currency=PL", "currency"),
        ("currency=P1N", "currency"),
        ("category_id=not-a-uuid", "category_id"),
        ("tag_id=not-a-uuid", "tag_id"),
    ] {
        let reply = get(&a, &format!("{URL}?{query}")).await;
        assert_eq!(reply.status, StatusCode::UNPROCESSABLE_ENTITY, "{query}");
        assert_eq!(
            reply.json()["detail"][0]["loc"],
            json!(["query", field]),
            "{query}"
        );
    }
}
