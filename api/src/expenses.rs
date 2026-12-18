//! Expenses: create, get, list, patch and delete (`docs/spec.md` §7.3).
//!
//! Extending this module (#65 links, #62 filters):
//! - `ExpenseRow` is what the two read queries select; `ExpenseRead::from(row)` is where `tags`
//!   (and `category_id`) get filled in.
//! - [`ExpenseFilters`] is the list query. A filter is a field there plus one
//!   `AND ($n::type IS NULL OR column = $n)` line in both `list` queries (count and page).
//! - `ExpenseCreate`/`ExpensePatch` take the new fields; `patch` uses `CASE WHEN $flag` in the
//!   `UPDATE` for fields that `null` can clear.

use axum::{Json, extract::State, http::StatusCode};
use chrono::{DateTime, NaiveDate, Utc};
use garde::Validate;
use rust_decimal::Decimal;
use serde::{Deserialize, Deserializer, Serialize};
use sqlx::{PgConnection, PgPool};
use utoipa::ToSchema;
use uuid::Uuid;

use crate::{
    current_user::CurrentUser,
    error::ApiError,
    extract::{IdPath, ValidJson, ValidPath, ValidQuery},
    money::Amount,
    pagination::{Page, PageParams},
};

#[derive(Serialize, ToSchema)]
pub struct ExpenseRead {
    id: Uuid,
    /// Always a two-place string: `"25.00"`.
    #[schema(value_type = String, example = "25.00")]
    amount: Amount,
    currency: String,
    date: NaiveDate,
    category_id: Option<Uuid>,
    description: Option<String>,
    source_url: Option<String>,
    is_planned: bool,
    tags: Vec<ExpenseTag>,
    /// The Receipt that backs this Expense, if any.
    receipt_id: Option<Uuid>,
    created_at: DateTime<Utc>,
    updated_at: DateTime<Utc>,
}

#[derive(Serialize, ToSchema)]
pub struct ExpenseTag {
    id: Uuid,
    name: String,
}

struct ExpenseRow {
    id: Uuid,
    amount: Decimal,
    currency: String,
    date: NaiveDate,
    category_id: Option<Uuid>,
    description: Option<String>,
    source_url: Option<String>,
    is_planned: bool,
    receipt_id: Option<Uuid>,
    created_at: DateTime<Utc>,
    updated_at: DateTime<Utc>,
}

impl From<ExpenseRow> for ExpenseRead {
    fn from(row: ExpenseRow) -> Self {
        Self {
            id: row.id,
            amount: Amount::from_db(row.amount),
            currency: row.currency,
            date: row.date,
            category_id: row.category_id,
            description: row.description,
            source_url: row.source_url,
            is_planned: row.is_planned,
            tags: Vec::new(),
            receipt_id: row.receipt_id,
            created_at: row.created_at,
            updated_at: row.updated_at,
        }
    }
}

#[derive(Deserialize, Validate, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct ExpenseCreate {
    /// A JSON number or string, above 0, at most two decimals.
    #[schema(value_type = String, example = "25.00")]
    #[garde(skip)]
    amount: Amount,
    /// Three letters, stored uppercase. Default `PLN`.
    #[serde(default = "default_currency", deserialize_with = "currency")]
    #[garde(skip)]
    #[schema(value_type = String, default = "PLN", min_length = 3, max_length = 3)]
    currency: String,
    #[garde(skip)]
    date: NaiveDate,
    #[serde(default)]
    #[garde(length(chars, max = 500))]
    #[schema(max_length = 500)]
    description: Option<String>,
    #[serde(default)]
    #[garde(skip)]
    source_url: Option<String>,
    #[serde(default)]
    #[garde(skip)]
    is_planned: bool,
}

/// Only the fields sent change. `description` and `source_url` can be cleared with `null`; for
/// the other fields `null` is a `422`.
#[derive(Deserialize, Validate, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct ExpensePatch {
    #[serde(default, deserialize_with = "present")]
    #[schema(value_type = Option<String>, example = "25.00")]
    #[garde(skip)]
    amount: Option<Amount>,
    #[serde(default, deserialize_with = "present_currency")]
    #[schema(value_type = Option<String>, min_length = 3, max_length = 3)]
    #[garde(skip)]
    currency: Option<String>,
    #[serde(default, deserialize_with = "present")]
    #[garde(skip)]
    date: Option<NaiveDate>,
    /// Absent keeps it, `null` clears it.
    #[serde(default, deserialize_with = "nullable")]
    #[schema(value_type = Option<String>, max_length = 500)]
    #[garde(inner(inner(length(chars, max = 500))))]
    description: Option<Option<String>>,
    /// Absent keeps it, `null` clears it.
    #[serde(default, deserialize_with = "nullable")]
    #[schema(value_type = Option<String>)]
    #[garde(skip)]
    source_url: Option<Option<String>>,
    #[serde(default, deserialize_with = "present")]
    #[garde(skip)]
    is_planned: Option<bool>,
}

fn default_currency() -> String {
    "PLN".into()
}

/// Three ASCII letters, uppercased.
fn currency<'de, D: Deserializer<'de>>(deserializer: D) -> Result<String, D::Error> {
    let code = String::deserialize(deserializer)?;
    if code.len() == 3 && code.chars().all(|c| c.is_ascii_alphabetic()) {
        Ok(code.to_ascii_uppercase())
    } else {
        Err(serde::de::Error::custom("currency must be three letters"))
    }
}

fn present_currency<'de, D: Deserializer<'de>>(
    deserializer: D,
) -> Result<Option<String>, D::Error> {
    currency(deserializer).map(Some)
}

/// For a PATCH field that may be absent but not `null`: absent is `None` (`#[serde(default)]`),
/// `null` fails like any wrong type.
fn present<'de, T: Deserialize<'de>, D: Deserializer<'de>>(
    deserializer: D,
) -> Result<Option<T>, D::Error> {
    T::deserialize(deserializer).map(Some)
}

/// For a PATCH field that `null` clears: absent is `None`, `null` is `Some(None)`.
fn nullable<'de, T: Deserialize<'de>, D: Deserializer<'de>>(
    deserializer: D,
) -> Result<Option<Option<T>>, D::Error> {
    Option::<T>::deserialize(deserializer).map(Some)
}

/// The list query. Filters of #62 go here.
#[derive(Deserialize, Validate)]
pub struct ExpenseFilters {}

fn not_found() -> ApiError {
    ApiError::not_found_with("Expense not found")
}

async fn find(
    conn: &mut PgConnection,
    user_id: Uuid,
    id: Uuid,
) -> Result<Option<ExpenseRead>, sqlx::Error> {
    let row = sqlx::query_as!(
        ExpenseRow,
        r#"SELECT e.id, e.amount, e.currency, e.date, e.category_id, e.description, e.source_url,
                  e.is_planned, r.id AS "receipt_id?", e.created_at, e.updated_at
           FROM expenses e LEFT JOIN receipts r ON r.expense_id = e.id
           WHERE e.id = $1 AND e.user_id = $2"#,
        id,
        user_id
    )
    .fetch_optional(conn)
    .await?;
    Ok(row.map(ExpenseRead::from))
}

/// `422` for an invalid body; unknown fields are rejected.
#[utoipa::path(
    post, path = "/api/v1/expenses", tag = "expenses", request_body = ExpenseCreate,
    responses((status = 201, body = ExpenseRead), (status = 422))
)]
pub async fn create(
    State(pool): State<PgPool>,
    user: CurrentUser,
    ValidJson(body): ValidJson<ExpenseCreate>,
) -> Result<(StatusCode, Json<ExpenseRead>), ApiError> {
    let mut tx = pool.begin().await?;
    let id = Uuid::new_v4();
    sqlx::query!(
        "INSERT INTO expenses (id, user_id, amount, currency, date, description, source_url, is_planned)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)",
        id,
        user.id,
        body.amount.value(),
        body.currency,
        body.date,
        body.description,
        body.source_url,
        body.is_planned
    )
    .execute(&mut *tx)
    .await?;
    let expense = find(&mut tx, user.id, id).await?.ok_or_else(not_found)?;
    tx.commit().await?;
    Ok((StatusCode::CREATED, Json(expense)))
}

/// The user's Expenses, newest `date` first, then newest `created_at`, then `id`.
#[utoipa::path(
    get, path = "/api/v1/expenses", tag = "expenses", params(PageParams),
    responses((status = 200, body = Page<ExpenseRead>), (status = 422))
)]
pub async fn list(
    State(pool): State<PgPool>,
    user: CurrentUser,
    ValidQuery(page): ValidQuery<PageParams>,
    ValidQuery(_filters): ValidQuery<ExpenseFilters>,
) -> Result<Json<Page<ExpenseRead>>, ApiError> {
    let total = sqlx::query_scalar!(
        r#"SELECT count(*) AS "count!" FROM expenses e WHERE e.user_id = $1"#,
        user.id
    )
    .fetch_one(&pool)
    .await?;
    let rows = sqlx::query_as!(
        ExpenseRow,
        r#"SELECT e.id, e.amount, e.currency, e.date, e.category_id, e.description, e.source_url,
                  e.is_planned, r.id AS "receipt_id?", e.created_at, e.updated_at
           FROM expenses e LEFT JOIN receipts r ON r.expense_id = e.id
           WHERE e.user_id = $1
           ORDER BY e.date DESC, e.created_at DESC, e.id DESC
           LIMIT $2 OFFSET $3"#,
        user.id,
        page.limit(),
        page.offset()
    )
    .fetch_all(&pool)
    .await?;
    let items = rows.into_iter().map(ExpenseRead::from).collect();
    Ok(Json(Page::new(items, total, page)))
}

#[utoipa::path(
    get, path = "/api/v1/expenses/{id}", tag = "expenses", params(("id" = Uuid, Path)),
    responses((status = 200, body = ExpenseRead), (status = 404), (status = 422))
)]
pub async fn get(
    State(pool): State<PgPool>,
    user: CurrentUser,
    ValidPath(IdPath { id }): ValidPath<IdPath>,
) -> Result<Json<ExpenseRead>, ApiError> {
    let mut conn = pool.acquire().await?;
    find(&mut conn, user.id, id)
        .await?
        .map(Json)
        .ok_or_else(not_found)
}

#[utoipa::path(
    patch, path = "/api/v1/expenses/{id}", tag = "expenses", request_body = ExpensePatch,
    params(("id" = Uuid, Path)),
    responses((status = 200, body = ExpenseRead), (status = 404), (status = 422))
)]
pub async fn patch(
    State(pool): State<PgPool>,
    user: CurrentUser,
    ValidPath(IdPath { id }): ValidPath<IdPath>,
    ValidJson(body): ValidJson<ExpensePatch>,
) -> Result<Json<ExpenseRead>, ApiError> {
    let mut tx = pool.begin().await?;
    let (set_description, description) = flatten(body.description);
    let (set_source_url, source_url) = flatten(body.source_url);
    let updated = sqlx::query!(
        "UPDATE expenses SET
            amount = COALESCE($3, amount),
            currency = COALESCE($4, currency),
            date = COALESCE($5, date),
            is_planned = COALESCE($6, is_planned),
            description = CASE WHEN $7 THEN $8 ELSE description END,
            source_url = CASE WHEN $9 THEN $10 ELSE source_url END
         WHERE id = $1 AND user_id = $2",
        id,
        user.id,
        body.amount.map(Amount::value),
        body.currency,
        body.date,
        body.is_planned,
        set_description,
        description,
        set_source_url,
        source_url
    )
    .execute(&mut *tx)
    .await?;
    if updated.rows_affected() == 0 {
        return Err(not_found());
    }
    let expense = find(&mut tx, user.id, id).await?.ok_or_else(not_found)?;
    tx.commit().await?;
    Ok(Json(expense))
}

/// `(was it sent, the value)`: how a clearable PATCH field reaches the `UPDATE`.
fn flatten<T>(field: Option<Option<T>>) -> (bool, Option<T>) {
    match field {
        Some(value) => (true, value),
        None => (false, None),
    }
}

/// A Receipt that backed the Expense becomes confirmable again (`ON DELETE SET NULL`).
#[utoipa::path(
    delete, path = "/api/v1/expenses/{id}", tag = "expenses", params(("id" = Uuid, Path)),
    responses((status = 204), (status = 404), (status = 422))
)]
pub async fn delete(
    State(pool): State<PgPool>,
    user: CurrentUser,
    ValidPath(IdPath { id }): ValidPath<IdPath>,
) -> Result<StatusCode, ApiError> {
    let result = sqlx::query!(
        "DELETE FROM expenses WHERE id = $1 AND user_id = $2",
        id,
        user.id
    )
    .execute(&pool)
    .await?;
    if result.rows_affected() == 0 {
        return Err(not_found());
    }
    Ok(StatusCode::NO_CONTENT)
}
