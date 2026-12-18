mod common;

use axum::http::StatusCode;
use common::{app_for, delete, get, patch, post};
use serde_json::{Value, json};
use sqlx::PgPool;
use uuid::Uuid;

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

fn not_found() -> Value {
    json!({"detail": "Expense not found", "code": "not_found"})
}

// --- create and get ---

#[sqlx::test]
async fn create_returns_the_expense_with_defaults(pool: PgPool) {
    let (a, _) = two_users(pool);

    let reply = post(&a, URL, json!({"amount": "25.00", "date": "2026-11-23"})).await;

    assert_eq!(reply.status, StatusCode::CREATED);
    let body = reply.json();
    assert_eq!(
        body,
        json!({
            "id": body["id"],
            "amount": "25.00",
            "currency": "PLN",
            "date": "2026-11-23",
            "description": null,
            "source_url": null,
            "is_planned": false,
            "category_id": null,
            "tags": [],
            "receipt_id": null,
            "created_at": body["created_at"],
            "updated_at": body["updated_at"],
        })
    );
    Uuid::parse_str(body["id"].as_str().unwrap()).unwrap();
    assert!(body["created_at"].as_str().unwrap().ends_with('Z'));
}

#[sqlx::test]
async fn create_accepts_every_field_and_normalizes_amount_and_currency(pool: PgPool) {
    let (a, _) = two_users(pool);

    let body = create(
        &a,
        json!({
            "amount": 12.5, "currency": "eur", "description": "Plectrums",
            "source_url": "https://example.com/order/1", "is_planned": true,
        }),
    )
    .await;

    assert_eq!(body["amount"], "12.50");
    assert_eq!(body["currency"], "EUR");
    assert_eq!(body["description"], "Plectrums");
    assert_eq!(body["source_url"], "https://example.com/order/1");
    assert_eq!(body["is_planned"], true);
}

#[sqlx::test]
async fn amounts_are_exact_decimals_whatever_way_they_are_sent(pool: PgPool) {
    let (a, _) = two_users(pool);
    let cases = [
        (json!("25"), "25.00"),
        (json!("25.5"), "25.50"),
        (json!("0.01"), "0.01"),
        (json!("25.100"), "25.10"),
        (json!("9999999999.99"), "9999999999.99"),
        (json!(25), "25.00"),
        (json!(25.1), "25.10"),
        (json!(0.07), "0.07"),
    ];

    for (sent, expected) in cases {
        let body = create(&a, json!({"amount": sent})).await;
        assert_eq!(body["amount"], expected, "sent {sent}");
        let fetched = get(&a, &format!("{URL}/{}", body["id"].as_str().unwrap())).await;
        assert_eq!(fetched.json()["amount"], expected, "sent {sent}");
    }
}

#[sqlx::test]
async fn create_rejects_invalid_bodies_with_the_validation_list(pool: PgPool) {
    let (a, _) = two_users(pool);
    let ok = json!({"amount": "25.00", "date": "2026-11-23"});
    let with = |key: &str, value: Value| {
        let mut body = ok.clone();
        body[key] = value;
        body
    };
    let cases = [
        (json!({"date": "2026-11-23"}), "amount"),
        (json!({"amount": "25.00"}), "date"),
        (with("amount", json!("0")), "amount"),
        (with("amount", json!(0)), "amount"),
        (with("amount", json!("0.00")), "amount"),
        (with("amount", json!("-1")), "amount"),
        (with("amount", json!(-5)), "amount"),
        (with("amount", json!("1.234")), "amount"),
        (with("amount", json!(25.123)), "amount"),
        (with("amount", json!("10000000000")), "amount"),
        (with("amount", json!("abc")), "amount"),
        (with("amount", json!("")), "amount"),
        (with("amount", json!("25,00")), "amount"),
        (with("amount", json!("NaN")), "amount"),
        (with("amount", json!(true)), "amount"),
        (with("amount", json!(null)), "amount"),
        (with("amount", json!([])), "amount"),
        (with("date", json!("23.11.2026")), "date"),
        (with("currency", json!("EURO")), "currency"),
        (with("currency", json!("E1R")), "currency"),
        (with("description", json!("x".repeat(501))), "description"),
        (with("surprise", json!(1)), "surprise"),
    ];

    for (body, field) in cases {
        let reply = post(&a, URL, body.clone()).await;
        assert_eq!(reply.status, StatusCode::UNPROCESSABLE_ENTITY, "{body}");
        assert_eq!(
            reply.json()["detail"][0]["loc"],
            json!(["body", field]),
            "{body}"
        );
    }
}

#[sqlx::test]
async fn a_description_of_500_characters_is_fine(pool: PgPool) {
    let (a, _) = two_users(pool);

    let body = create(&a, json!({"description": "ż".repeat(500)})).await;

    assert_eq!(body["description"].as_str().unwrap().chars().count(), 500);
}

#[sqlx::test]
async fn get_returns_own_expense(pool: PgPool) {
    let (a, _) = two_users(pool);
    let created = create(&a, json!({"description": "Strings"})).await;

    let reply = get(&a, &format!("{URL}/{}", created["id"].as_str().unwrap())).await;

    assert_eq!(reply.status, StatusCode::OK);
    assert_eq!(reply.json(), created);
}

#[sqlx::test]
async fn get_missing_expense_is_404(pool: PgPool) {
    let (a, _) = two_users(pool);

    let reply = get(&a, &format!("{URL}/{}", Uuid::new_v4())).await;

    assert_eq!(reply.status, StatusCode::NOT_FOUND);
    assert_eq!(reply.json(), not_found());
}

#[sqlx::test]
async fn get_malformed_id_is_422_located_in_the_path(pool: PgPool) {
    let (a, _) = two_users(pool);

    let reply = get(&a, &format!("{URL}/not-a-uuid")).await;

    assert_eq!(reply.status, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(
        reply.json()["detail"][0]["loc"],
        json!(["path", "expense_id"])
    );
}

// --- list and pagination ---

async fn set_created_at(pool: &PgPool, id: &Value, created_at: &str) {
    sqlx::query("UPDATE expenses SET created_at = $2::timestamptz WHERE id = $1::uuid")
        .bind(id.as_str().unwrap())
        .bind(created_at)
        .execute(pool)
        .await
        .unwrap();
}

#[sqlx::test]
async fn list_orders_by_date_then_created_at_newest_first(pool: PgPool) {
    let (a, _) = two_users(pool.clone());
    let rows = [
        ("old", "2026-01-01", "2026-11-01T00:00:00Z"),
        ("same-day-earlier", "2026-06-01", "2026-11-01T00:00:00Z"),
        ("same-day-later", "2026-06-01", "2026-11-01T01:00:00Z"),
        ("newest", "2026-12-01", "2026-11-01T00:00:00Z"),
    ];
    for (description, date, created_at) in rows {
        let body = create(&a, json!({"description": description, "date": date})).await;
        set_created_at(&pool, &body["id"], created_at).await;
    }

    let reply = get(&a, URL).await;

    assert_eq!(reply.status, StatusCode::OK);
    let body = reply.json();
    let order: Vec<&str> = body["items"]
        .as_array()
        .unwrap()
        .iter()
        .map(|i| i["description"].as_str().unwrap())
        .collect();
    assert_eq!(
        order,
        ["newest", "same-day-later", "same-day-earlier", "old"]
    );
    assert_eq!(
        (&body["total"], &body["limit"], &body["offset"]),
        (&json!(4), &json!(20), &json!(0))
    );
}

#[sqlx::test]
async fn list_breaks_ties_by_id_descending(pool: PgPool) {
    let (a, _) = two_users(pool.clone());
    let mut ids = vec![];
    for _ in 0..3 {
        let body = create(&a, json!({})).await;
        set_created_at(&pool, &body["id"], "2026-11-01T00:00:00Z").await;
        ids.push(body["id"].as_str().unwrap().to_owned());
    }
    ids.sort();
    ids.reverse();

    let body = get(&a, URL).await.json();

    let listed: Vec<&str> = body["items"]
        .as_array()
        .unwrap()
        .iter()
        .map(|i| i["id"].as_str().unwrap())
        .collect();
    assert_eq!(listed, ids);
}

#[sqlx::test]
async fn list_paginates_with_limit_and_offset(pool: PgPool) {
    let (a, _) = two_users(pool);
    for day in ["2026-11-01", "2026-11-02", "2026-11-03"] {
        create(&a, json!({"date": day})).await;
    }

    let body = get(&a, &format!("{URL}?limit=1&offset=1")).await.json();

    assert_eq!(body["items"].as_array().unwrap().len(), 1);
    assert_eq!(body["items"][0]["date"], "2026-11-02");
    assert_eq!(
        (&body["total"], &body["limit"], &body["offset"]),
        (&json!(3), &json!(1), &json!(1))
    );
}

#[sqlx::test]
async fn list_past_the_end_is_empty_but_counts(pool: PgPool) {
    let (a, _) = two_users(pool);
    create(&a, json!({})).await;

    let body = get(&a, &format!("{URL}?offset=5")).await.json();

    assert_eq!(body["items"], json!([]));
    assert_eq!(body["total"], 1);
}

#[sqlx::test]
async fn list_accepts_the_maximum_limit(pool: PgPool) {
    let (a, _) = two_users(pool);

    let reply = get(&a, &format!("{URL}?limit=100&offset=40")).await;

    assert_eq!(reply.status, StatusCode::OK);
    assert_eq!(reply.json()["limit"], 100);
}

#[sqlx::test]
async fn list_rejects_invalid_pagination_located_in_the_query(pool: PgPool) {
    let (a, _) = two_users(pool);

    for (query, field) in [
        ("limit=0", "limit"),
        ("limit=101", "limit"),
        ("limit=-1", "limit"),
        ("offset=-1", "offset"),
        ("limit=many", "limit"),
        ("offset=1.5", "offset"),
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

// --- patch ---

#[sqlx::test]
async fn patch_changes_only_fields_in_the_body(pool: PgPool) {
    let (a, _) = two_users(pool);
    let created = create(
        &a,
        json!({"description": "Strings", "source_url": "https://example.com", "currency": "EUR"}),
    )
    .await;

    let reply = patch(
        &a,
        &format!("{URL}/{}", created["id"].as_str().unwrap()),
        json!({"amount": 30}),
    )
    .await;

    assert_eq!(reply.status, StatusCode::OK);
    let mut expected = created.clone();
    expected["amount"] = json!("30.00");
    let mut got = reply.json();
    assert_ne!(got["updated_at"], Value::Null);
    got["updated_at"] = expected["updated_at"].clone();
    assert_eq!(got, expected);
}

#[sqlx::test]
async fn patch_null_clears_description_and_source_url(pool: PgPool) {
    let (a, _) = two_users(pool);
    let created = create(
        &a,
        json!({"description": "Strings", "source_url": "https://example.com"}),
    )
    .await;
    let url = format!("{URL}/{}", created["id"].as_str().unwrap());

    let reply = patch(&a, &url, json!({"description": null, "source_url": null})).await;

    assert_eq!(reply.status, StatusCode::OK);
    let body = reply.json();
    assert_eq!(
        (&body["description"], &body["source_url"]),
        (&Value::Null, &Value::Null)
    );
    assert_eq!(body["amount"], "25.00");
}

#[sqlx::test]
async fn patch_absent_keeps_and_present_replaces_clearable_fields(pool: PgPool) {
    let (a, _) = two_users(pool);
    let created = create(
        &a,
        json!({"description": "Strings", "source_url": "https://example.com"}),
    )
    .await;
    let url = format!("{URL}/{}", created["id"].as_str().unwrap());

    let body = patch(&a, &url, json!({"description": "Picks"}))
        .await
        .json();

    assert_eq!(body["description"], "Picks");
    assert_eq!(body["source_url"], "https://example.com");
}

#[sqlx::test]
async fn patch_change_persists(pool: PgPool) {
    let (a, _) = two_users(pool);
    let created = create(&a, json!({})).await;
    let url = format!("{URL}/{}", created["id"].as_str().unwrap());

    patch(
        &a,
        &url,
        json!({"date": "2026-01-02", "currency": "usd", "is_planned": true}),
    )
    .await;

    let body = get(&a, &url).await.json();
    assert_eq!(
        (&body["date"], &body["currency"], &body["is_planned"]),
        (&json!("2026-01-02"), &json!("USD"), &json!(true))
    );
}

#[sqlx::test]
async fn patch_refreshes_updated_at(pool: PgPool) {
    let (a, _) = two_users(pool.clone());
    let created = create(&a, json!({})).await;
    let url = format!("{URL}/{}", created["id"].as_str().unwrap());
    sqlx::query("UPDATE expenses SET updated_at = '2000-01-01T00:00:00Z'")
        .execute(&pool)
        .await
        .unwrap();

    let body = patch(&a, &url, json!({"amount": "1.00"})).await.json();

    assert!(body["updated_at"].as_str().unwrap() > "2020");
}

#[sqlx::test]
async fn patch_rejects_invalid_bodies(pool: PgPool) {
    let (a, _) = two_users(pool);
    let created = create(&a, json!({})).await;
    let url = format!("{URL}/{}", created["id"].as_str().unwrap());

    for (body, field) in [
        (json!({"amount": null}), "amount"),
        (json!({"currency": null}), "currency"),
        (json!({"date": null}), "date"),
        (json!({"is_planned": null}), "is_planned"),
        (json!({"amount": "0.00"}), "amount"),
        (json!({"amount": "1.001"}), "amount"),
        (json!({"currency": "PL"}), "currency"),
        (json!({"description": "x".repeat(501)}), "description"),
        (json!({"surprise": 1}), "surprise"),
    ] {
        let reply = patch(&a, &url, body.clone()).await;
        assert_eq!(reply.status, StatusCode::UNPROCESSABLE_ENTITY, "{body}");
        assert_eq!(
            reply.json()["detail"][0]["loc"],
            json!(["body", field]),
            "{body}"
        );
    }
    assert_eq!(get(&a, &url).await.json()["amount"], "25.00");
}

#[sqlx::test]
async fn patch_missing_expense_is_404(pool: PgPool) {
    let (a, _) = two_users(pool);

    let reply = patch(
        &a,
        &format!("{URL}/{}", Uuid::new_v4()),
        json!({"amount": "1.00"}),
    )
    .await;

    assert_eq!(reply.status, StatusCode::NOT_FOUND);
    assert_eq!(reply.json(), not_found());
}

// --- delete ---

#[sqlx::test]
async fn delete_removes_the_expense(pool: PgPool) {
    let (a, _) = two_users(pool);
    let created = create(&a, json!({})).await;
    let url = format!("{URL}/{}", created["id"].as_str().unwrap());

    let reply = delete(&a, &url).await;

    assert_eq!(reply.status, StatusCode::NO_CONTENT);
    assert!(reply.body.is_empty());
    assert_eq!(get(&a, &url).await.status, StatusCode::NOT_FOUND);
}

#[sqlx::test]
async fn delete_missing_expense_is_404(pool: PgPool) {
    let (a, _) = two_users(pool);

    let reply = delete(&a, &format!("{URL}/{}", Uuid::new_v4())).await;

    assert_eq!(reply.status, StatusCode::NOT_FOUND);
    assert_eq!(reply.json(), not_found());
}

// --- ownership ---

#[sqlx::test]
async fn another_users_expense_is_absent(pool: PgPool) {
    let (a, b) = two_users(pool);
    let created = create(&a, json!({"description": "A's"})).await;
    let url = format!("{URL}/{}", created["id"].as_str().unwrap());

    let got = get(&b, &url).await;
    let patched = patch(&b, &url, json!({"description": "B was here"})).await;
    let deleted = delete(&b, &url).await;
    let listed = get(&b, URL).await.json();

    for reply in [got, patched, deleted] {
        assert_eq!(reply.status, StatusCode::NOT_FOUND);
        assert_eq!(reply.json(), not_found());
    }
    assert_eq!(
        (&listed["items"], &listed["total"]),
        (&json!([]), &json!(0))
    );
    assert_eq!(get(&a, &url).await.json(), created);
}

// --- receipts ---

async fn insert_receipt(pool: &PgPool, user: &str, expense_id: &str) -> Uuid {
    let id = Uuid::new_v4();
    sqlx::query(
        "INSERT INTO receipts (id, user_id, file_path, content_type, status, expense_id)
         VALUES ($1, (SELECT id FROM users WHERE email = $2), 'x.jpg', 'image/jpeg', 'done', $3::uuid)",
    )
    .bind(id)
    .bind(user)
    .bind(expense_id)
    .execute(pool)
    .await
    .unwrap();
    id
}

#[sqlx::test]
async fn receipt_id_is_the_backing_receipts_id_or_null(pool: PgPool) {
    let (a, _) = two_users(pool.clone());
    let plain = create(&a, json!({})).await;
    let backed = create(&a, json!({"date": "2026-11-24"})).await;
    let backed_id = backed["id"].as_str().unwrap();
    let receipt = insert_receipt(&pool, "a@example.com", backed_id).await;

    let one = get(&a, &format!("{URL}/{backed_id}")).await.json();
    let list = get(&a, URL).await.json();
    let patched = patch(&a, &format!("{URL}/{backed_id}"), json!({"amount": "2"}))
        .await
        .json();

    assert_eq!(plain["receipt_id"], Value::Null);
    assert_eq!(one["receipt_id"], json!(receipt));
    assert_eq!(patched["receipt_id"], json!(receipt));
    assert_eq!(list["items"][0]["receipt_id"], json!(receipt));
    assert_eq!(list["items"][1]["receipt_id"], Value::Null);
}

#[sqlx::test]
async fn deleting_an_expense_frees_its_receipt(pool: PgPool) {
    let (a, _) = two_users(pool.clone());
    let created = create(&a, json!({})).await;
    let id = created["id"].as_str().unwrap();
    let receipt = insert_receipt(&pool, "a@example.com", id).await;

    let reply = delete(&a, &format!("{URL}/{id}")).await;

    assert_eq!(reply.status, StatusCode::NO_CONTENT);
    let linked: Option<Uuid> = sqlx::query_scalar("SELECT expense_id FROM receipts WHERE id = $1")
        .bind(receipt)
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(linked, None);
}

// --- docs ---

#[sqlx::test]
async fn the_expense_endpoints_are_in_the_openapi(pool: PgPool) {
    let (a, _) = two_users(pool);

    let spec = get(&a, "/openapi.json").await.json();

    assert!(spec["paths"]["/api/v1/expenses"]["post"].is_object());
    assert!(spec["paths"]["/api/v1/expenses"]["get"].is_object());
    for method in ["get", "patch", "delete"] {
        assert!(
            spec["paths"]["/api/v1/expenses/{expense_id}"][method].is_object(),
            "{method}"
        );
    }
}
