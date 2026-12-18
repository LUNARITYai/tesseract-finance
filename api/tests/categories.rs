mod common;

use axum::http::StatusCode;
use common::{app_for, delete, get, patch, post};
use serde_json::{Value, json};
use sqlx::PgPool;
use uuid::Uuid;

const URL: &str = "/api/v1/categories";
const SEEDED: [&str; 7] = [
    "Entertainment",
    "Groceries",
    "Health",
    "Housing",
    "Music gear",
    "Other",
    "Transport",
];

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

fn uri(category: &Value) -> String {
    format!("{URL}/{}", category["id"].as_str().unwrap())
}

async fn global_id(app: &axum::Router, name: &str) -> String {
    get(app, URL)
        .await
        .json()
        .as_array()
        .unwrap()
        .iter()
        .find(|c| c["name"] == name)
        .unwrap()["id"]
        .as_str()
        .unwrap()
        .to_owned()
}

#[sqlx::test]
async fn list_returns_the_seeded_global_categories(pool: PgPool) {
    let (a, _) = two_users(pool);

    let reply = get(&a, URL).await;

    assert_eq!(reply.status, StatusCode::OK);
    let items = reply.json();
    let items = items.as_array().unwrap();
    let names: Vec<_> = items.iter().map(|c| c["name"].as_str().unwrap()).collect();
    assert_eq!(names, SEEDED);
    for item in items {
        assert_eq!(item["is_global"], true);
        let mut keys: Vec<_> = item.as_object().unwrap().keys().cloned().collect();
        keys.sort();
        assert_eq!(keys, ["id", "is_global", "name"]);
    }
}

#[sqlx::test]
async fn create_returns_a_non_global_category_visible_in_the_list(pool: PgPool) {
    let (a, _) = two_users(pool);

    let created = create(&a, "Vinyl").await;

    assert_eq!(created["name"], "Vinyl");
    assert_eq!(created["is_global"], false);
    Uuid::parse_str(created["id"].as_str().unwrap()).unwrap();
    let list = get(&a, URL).await.json();
    assert!(list.as_array().unwrap().contains(&created));
    assert_eq!(list.as_array().unwrap().len(), SEEDED.len() + 1);
}

#[sqlx::test]
async fn list_mixes_global_and_own_ordered_by_name(pool: PgPool) {
    let (a, b) = two_users(pool);
    create(&a, "Books").await;
    create(&b, "Theirs").await;

    let list = get(&a, URL).await.json();

    let names: Vec<_> = list
        .as_array()
        .unwrap()
        .iter()
        .map(|c| c["name"].as_str().unwrap())
        .collect();
    assert_eq!(
        names,
        [
            "Books",
            "Entertainment",
            "Groceries",
            "Health",
            "Housing",
            "Music gear",
            "Other",
            "Transport"
        ]
    );
}

#[sqlx::test]
async fn names_are_trimmed_and_blank_ones_rejected(pool: PgPool) {
    let (a, _) = two_users(pool);

    assert_eq!(create(&a, "  Vinyl ").await["name"], "Vinyl");
    for name in ["  ".to_owned(), "x".repeat(101)] {
        let reply = post(&a, URL, json!({"name": name})).await;
        assert_eq!(reply.status, StatusCode::UNPROCESSABLE_ENTITY);
        assert_eq!(reply.json()["detail"][0]["loc"], json!(["body", "name"]));
    }
    assert!(
        post(&a, URL, json!({"name": "x".repeat(100)}))
            .await
            .status
            .is_success()
    );
}

#[sqlx::test]
async fn create_with_a_global_name_ignoring_case_is_a_conflict(pool: PgPool) {
    let (a, _) = two_users(pool);

    let reply = post(&a, URL, json!({"name": "gROCERIES"})).await;

    assert_eq!(reply.status, StatusCode::CONFLICT);
    assert_eq!(reply.json()["code"], "conflict");
}

#[sqlx::test]
async fn create_with_an_own_name_ignoring_case_is_a_conflict(pool: PgPool) {
    let (a, _) = two_users(pool);
    create(&a, "Vinyl").await;

    let reply = post(&a, URL, json!({"name": "vinyl"})).await;

    assert_eq!(reply.status, StatusCode::CONFLICT);
}

#[sqlx::test]
async fn users_may_share_a_category_name(pool: PgPool) {
    let (a, b) = two_users(pool);
    create(&a, "Vinyl").await;

    assert_eq!(
        post(&b, URL, json!({"name": "Vinyl"})).await.status,
        StatusCode::CREATED
    );
}

#[sqlx::test]
async fn rename_updates_the_category(pool: PgPool) {
    let (a, _) = two_users(pool);
    let created = create(&a, "Vinyl").await;

    let reply = patch(&a, &uri(&created), json!({"name": "Records"})).await;

    assert_eq!(reply.status, StatusCode::OK);
    let mut expected = created.clone();
    expected["name"] = json!("Records");
    assert_eq!(reply.json(), expected);
    assert!(
        get(&a, URL)
            .await
            .json()
            .as_array()
            .unwrap()
            .contains(&expected)
    );
}

#[sqlx::test]
async fn rename_to_its_own_name_in_another_case_is_allowed(pool: PgPool) {
    let (a, _) = two_users(pool);
    let created = create(&a, "Vinyl").await;

    let reply = patch(&a, &uri(&created), json!({"name": "VINYL"})).await;

    assert_eq!(reply.status, StatusCode::OK);
    assert_eq!(reply.json()["name"], "VINYL");
}

#[sqlx::test]
async fn rename_into_another_own_or_a_global_name_is_a_conflict(pool: PgPool) {
    let (a, _) = two_users(pool);
    create(&a, "Vinyl").await;
    let other = create(&a, "Books").await;

    for name in ["vINYL", "transport"] {
        let reply = patch(&a, &uri(&other), json!({"name": name})).await;
        assert_eq!(reply.status, StatusCode::CONFLICT, "{name}");
    }
}

#[sqlx::test]
async fn delete_removes_the_category(pool: PgPool) {
    let (a, _) = two_users(pool);
    let created = create(&a, "Vinyl").await;

    let reply = delete(&a, &uri(&created)).await;

    assert_eq!(reply.status, StatusCode::NO_CONTENT);
    assert!(reply.body.is_empty());
    assert!(
        !get(&a, URL)
            .await
            .json()
            .as_array()
            .unwrap()
            .contains(&created)
    );
}

#[sqlx::test]
async fn deleting_a_category_keeps_its_expenses_without_a_category(pool: PgPool) {
    let (a, _) = two_users(pool.clone());
    let created = create(&a, "Vinyl").await;
    let category_id: Uuid = created["id"].as_str().unwrap().parse().unwrap();
    // Expenses have no endpoint in this ticket: insert one by hand.
    let user_id = sqlx::query_scalar!("SELECT id FROM users")
        .fetch_one(&pool)
        .await
        .unwrap();
    let expense_id = Uuid::new_v4();
    sqlx::query!(
        "INSERT INTO expenses (id, user_id, amount, currency, date, category_id) VALUES ($1, $2, 5, 'PLN', '2026-11-23', $3)",
        expense_id,
        user_id,
        category_id
    )
    .execute(&pool)
    .await
    .unwrap();

    delete(&a, &uri(&created)).await;

    let left = sqlx::query_scalar!("SELECT category_id FROM expenses WHERE id = $1", expense_id)
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(left, None);
}

#[sqlx::test]
async fn changing_or_deleting_a_global_category_is_forbidden(pool: PgPool) {
    let (a, _) = two_users(pool);
    let uri = format!("{URL}/{}", global_id(&a, "Groceries").await);

    let renamed = patch(&a, &uri, json!({"name": "Food"})).await;
    let deleted = delete(&a, &uri).await;

    for reply in [renamed, deleted] {
        assert_eq!(reply.status, StatusCode::FORBIDDEN);
        assert_eq!(
            reply.json(),
            json!({"detail": "Global categories are read-only", "code": "forbidden"})
        );
    }
    assert!(
        get(&a, URL)
            .await
            .json()
            .as_array()
            .unwrap()
            .iter()
            .any(|c| c["name"] == "Groceries")
    );
}

#[sqlx::test]
async fn another_users_category_is_absent_and_not_found(pool: PgPool) {
    let (a, b) = two_users(pool);
    let created = create(&a, "Vinyl").await;
    let not_found = json!({"detail": "Category not found", "code": "not_found"});

    assert!(
        !get(&b, URL)
            .await
            .json()
            .as_array()
            .unwrap()
            .contains(&created)
    );
    let renamed = patch(&b, &uri(&created), json!({"name": "X"})).await;
    let deleted = delete(&b, &uri(&created)).await;

    for reply in [renamed, deleted] {
        assert_eq!(reply.status, StatusCode::NOT_FOUND);
        assert_eq!(reply.json(), not_found);
    }
    assert!(
        get(&a, URL)
            .await
            .json()
            .as_array()
            .unwrap()
            .contains(&created)
    );
}

#[sqlx::test]
async fn unknown_category_is_not_found(pool: PgPool) {
    let (a, _) = two_users(pool);

    let reply = delete(&a, &format!("{URL}/{}", Uuid::new_v4())).await;

    assert_eq!(reply.status, StatusCode::NOT_FOUND);
}

#[sqlx::test]
async fn an_unknown_field_or_malformed_id_is_rejected(pool: PgPool) {
    let (a, _) = two_users(pool);

    let extra = post(&a, URL, json!({"name": "X", "colour": "red"})).await;
    let bad_id = delete(&a, &format!("{URL}/not-a-uuid")).await;

    assert_eq!(extra.status, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(extra.json()["detail"][0]["loc"], json!(["body", "colour"]));
    assert_eq!(bad_id.status, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(
        bad_id.json()["detail"][0]["loc"],
        json!(["path", "category_id"])
    );
}

/// Port of `test_categories_service`: requests that pass any name check together, and lose at
/// the unique index. The answer must be a `409`, never a `500`.
async fn race(requests: Vec<(axum::Router, Option<String>, Value)>) -> Vec<StatusCode> {
    let mut set = tokio::task::JoinSet::new();
    for (app, uri, body) in requests {
        set.spawn(async move {
            match uri {
                Some(uri) => patch(&app, &uri, body).await.status,
                None => post(&app, URL, body).await.status,
            }
        });
    }
    set.join_all().await
}

#[sqlx::test]
async fn racing_creates_of_one_name_give_one_created_and_conflicts(pool: PgPool) {
    let (a, _) = two_users(pool);

    let statuses = race(
        (0..8)
            .map(|_| (a.clone(), None, json!({"name": "Vinyl"})))
            .collect(),
    )
    .await;

    let created = statuses
        .iter()
        .filter(|s| **s == StatusCode::CREATED)
        .count();
    let conflicts = statuses
        .iter()
        .filter(|s| **s == StatusCode::CONFLICT)
        .count();
    assert_eq!((created, conflicts), (1, 7));
}

#[sqlx::test]
async fn racing_renames_into_one_name_give_conflicts_never_errors(pool: PgPool) {
    let (a, _) = two_users(pool);
    let mut requests = Vec::new();
    for i in 0..6 {
        let category = create(&a, &format!("Old {i}")).await;
        requests.push((a.clone(), Some(uri(&category)), json!({"name": "Vinyl"})));
    }

    let statuses = race(requests).await;

    let ok = statuses.iter().filter(|s| **s == StatusCode::OK).count();
    let conflicts = statuses
        .iter()
        .filter(|s| **s == StatusCode::CONFLICT)
        .count();
    assert_eq!((ok, conflicts), (1, 5));
}

#[sqlx::test]
async fn the_endpoints_appear_in_the_openapi(pool: PgPool) {
    let (a, _) = two_users(pool);

    let spec = get(&a, "/openapi.json").await.json();

    assert!(spec["paths"]["/api/v1/categories"]["get"].is_object());
    assert!(spec["paths"]["/api/v1/categories"]["post"].is_object());
    assert!(spec["paths"]["/api/v1/categories/{category_id}"]["patch"].is_object());
    assert!(spec["paths"]["/api/v1/categories/{category_id}"]["delete"].is_object());
}
