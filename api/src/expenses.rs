//! Expenses: create, get, list, patch and delete (`docs/spec.md` §7.3).
//!
//! Extending this module:
//! - `ExpenseRow` is what the two read queries select; `with_tags` adds the Tags (one query for a
//!   whole page). `category_id` is a plain column, so a filter on it needs no join.
//! - Tags live in `expense_tags`; a filter by `tag_id` is an `EXISTS` on it, scoped by the
//!   user's own `expenses.user_id`.
//! - [`ExpenseFilters`] is the list query (all filters of #62). A filter is a field there plus one
//!   `AND ($n::type IS NULL OR column = $n)` line in both `list` queries (count and page).
//! - `ExpenseCreate`/`ExpensePatch` take the new fields; `patch` uses `CASE WHEN $flag` in the
//!   `UPDATE` for fields that `null` can clear.

use axum::{Json, extract::State, http::StatusCode};
use chrono::{DateTime, NaiveDate, Utc};
use garde::Validate;
use rust_decimal::Decimal;
use serde::{Deserialize, Deserializer, Serialize};
use sqlx::{PgConnection, PgPool};
use std::collections::HashMap;
use utoipa::{IntoParams, ToSchema};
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

impl ExpenseRow {
    fn with_tags(self, tags: Vec<ExpenseTag>) -> ExpenseRead {
        let row = self;
        ExpenseRead {
            id: row.id,
            amount: Amount::from_db(row.amount),
            currency: row.currency,
            date: row.date,
            category_id: row.category_id,
            description: row.description,
            source_url: row.source_url,
            is_planned: row.is_planned,
            tags,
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
    /// A Global Category or one of the user's own.
    #[serde(default)]
    #[garde(skip)]
    category_id: Option<Uuid>,
    /// Tags of the user, by id. Unknown or foreign ones are a `422`; repeats count once.
    #[serde(default)]
    #[garde(skip)]
    tag_ids: Vec<Uuid>,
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
    /// Absent keeps it, `null` clears it.
    #[serde(default, deserialize_with = "nullable")]
    #[garde(skip)]
    category_id: Option<Option<Uuid>>,
    /// Absent keeps the Tags; a list replaces the whole set; `null` is a `422`.
    #[serde(default, deserialize_with = "present")]
    #[garde(skip)]
    tag_ids: Option<Vec<Uuid>>,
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

/// The list query. Filters combine with AND; `start_date` and `end_date` are inclusive.
#[derive(Deserialize, Validate, IntoParams)]
#[into_params(parameter_in = Query)]
pub struct ExpenseFilters {
    #[garde(skip)]
    category_id: Option<Uuid>,
    #[garde(skip)]
    tag_id: Option<Uuid>,
    #[garde(skip)]
    is_planned: Option<bool>,
    #[garde(skip)]
    start_date: Option<NaiveDate>,
    #[garde(skip)]
    end_date: Option<NaiveDate>,
    /// Three letters, any case.
    #[serde(default, deserialize_with = "present_currency")]
    #[garde(skip)]
    currency: Option<String>,
}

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
    .fetch_optional(&mut *conn)
    .await?;
    let Some(row) = row else { return Ok(None) };
    let mut tags = tags_of(conn, &[row.id]).await?;
    Ok(Some(row.with_tags(tags.remove(&id).unwrap_or_default())))
}

/// The Tags of the given Expenses, by Expense id, each list by name then id.
async fn tags_of(
    conn: &mut PgConnection,
    expense_ids: &[Uuid],
) -> Result<HashMap<Uuid, Vec<ExpenseTag>>, sqlx::Error> {
    let rows = sqlx::query!(
        "SELECT et.expense_id, t.id, t.name
         FROM expense_tags et JOIN tags t ON t.id = et.tag_id
         WHERE et.expense_id = ANY($1)
         ORDER BY t.name, t.id",
        expense_ids
    )
    .fetch_all(conn)
    .await?;
    let mut by_expense: HashMap<Uuid, Vec<ExpenseTag>> = HashMap::new();
    for row in rows {
        by_expense
            .entry(row.expense_id)
            .or_default()
            .push(ExpenseTag {
                id: row.id,
                name: row.name,
            });
    }
    Ok(by_expense)
}

/// The wording is the Python API's: `Unknown category_id`, `Unknown tag_ids`.
fn bad_link(field: &str) -> ApiError {
    ApiError::unprocessable(format!("Unknown {field}"))
}

/// A Category is valid when it is Global or the user's own.
async fn check_category(
    conn: &mut PgConnection,
    user_id: Uuid,
    category_id: Uuid,
) -> Result<(), ApiError> {
    let found = sqlx::query_scalar!(
        r#"SELECT EXISTS(
               SELECT 1 FROM categories WHERE id = $1 AND (user_id IS NULL OR user_id = $2)
           ) AS "found!""#,
        category_id,
        user_id
    )
    .fetch_one(conn)
    .await?;
    if found {
        Ok(())
    } else {
        Err(bad_link("category_id"))
    }
}

/// Makes `tag_ids` the Expense's whole set of Tags. Every one must be the user's.
async fn set_tags(
    conn: &mut PgConnection,
    user_id: Uuid,
    expense_id: Uuid,
    mut tag_ids: Vec<Uuid>,
) -> Result<(), ApiError> {
    tag_ids.sort();
    tag_ids.dedup();
    let owned = sqlx::query_scalar!(
        r#"SELECT count(*) AS "count!" FROM tags WHERE id = ANY($1) AND user_id = $2"#,
        &tag_ids,
        user_id
    )
    .fetch_one(&mut *conn)
    .await?;
    if owned != tag_ids.len() as i64 {
        return Err(bad_link("tag_ids"));
    }
    sqlx::query!("DELETE FROM expense_tags WHERE expense_id = $1", expense_id)
        .execute(&mut *conn)
        .await?;
    sqlx::query!(
        "INSERT INTO expense_tags (expense_id, tag_id) SELECT $1, unnest($2::uuid[])",
        expense_id,
        &tag_ids
    )
    .execute(&mut *conn)
    .await?;
    Ok(())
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
    if let Some(category_id) = body.category_id {
        check_category(&mut tx, user.id, category_id).await?;
    }
    let id = Uuid::new_v4();
    sqlx::query!(
        "INSERT INTO expenses (id, user_id, amount, currency, date, description, source_url, is_planned, category_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)",
        id,
        user.id,
        body.amount.value(),
        body.currency,
        body.date,
        body.description,
        body.source_url,
        body.is_planned,
        body.category_id
    )
    .execute(&mut *tx)
    .await?;
    set_tags(&mut tx, user.id, id, body.tag_ids).await?;
    let expense = find(&mut tx, user.id, id).await?.ok_or_else(not_found)?;
    tx.commit().await?;
    Ok((StatusCode::CREATED, Json(expense)))
}

/// The user's Expenses, newest `date` first, then newest `created_at`, then `id`.
#[utoipa::path(
    get, path = "/api/v1/expenses", tag = "expenses", params(PageParams, ExpenseFilters),
    responses((status = 200, body = Page<ExpenseRead>), (status = 422))
)]
pub async fn list(
    State(pool): State<PgPool>,
    user: CurrentUser,
    ValidQuery(page): ValidQuery<PageParams>,
    ValidQuery(filters): ValidQuery<ExpenseFilters>,
) -> Result<Json<Page<ExpenseRead>>, ApiError> {
    let total = sqlx::query_scalar!(
        r#"SELECT count(*) AS "count!" FROM expenses e
           WHERE e.user_id = $1
           AND ($2::uuid IS NULL OR e.category_id = $2)
           AND ($3::uuid IS NULL OR EXISTS (
                SELECT 1 FROM expense_tags et WHERE et.expense_id = e.id AND et.tag_id = $3))
           AND ($4::bool IS NULL OR e.is_planned = $4)
           AND ($5::date IS NULL OR e.date >= $5)
           AND ($6::date IS NULL OR e.date <= $6)
           AND ($7::text IS NULL OR e.currency = $7)"#,
        user.id,
        filters.category_id,
        filters.tag_id,
        filters.is_planned,
        filters.start_date,
        filters.end_date,
        filters.currency
    )
    .fetch_one(&pool)
    .await?;
    let rows = sqlx::query_as!(
        ExpenseRow,
        r#"SELECT e.id, e.amount, e.currency, e.date, e.category_id, e.description, e.source_url,
                  e.is_planned, r.id AS "receipt_id?", e.created_at, e.updated_at
           FROM expenses e LEFT JOIN receipts r ON r.expense_id = e.id
           WHERE e.user_id = $1
           AND ($4::uuid IS NULL OR e.category_id = $4)
           AND ($5::uuid IS NULL OR EXISTS (
                SELECT 1 FROM expense_tags et WHERE et.expense_id = e.id AND et.tag_id = $5))
           AND ($6::bool IS NULL OR e.is_planned = $6)
           AND ($7::date IS NULL OR e.date >= $7)
           AND ($8::date IS NULL OR e.date <= $8)
           AND ($9::text IS NULL OR e.currency = $9)
           ORDER BY e.date DESC, e.created_at DESC, e.id DESC
           LIMIT $2 OFFSET $3"#,
        user.id,
        page.limit(),
        page.offset(),
        filters.category_id,
        filters.tag_id,
        filters.is_planned,
        filters.start_date,
        filters.end_date,
        filters.currency
    )
    .fetch_all(&pool)
    .await?;
    let ids: Vec<Uuid> = rows.iter().map(|row| row.id).collect();
    let mut conn = pool.acquire().await?;
    let mut tags = tags_of(&mut conn, &ids).await?;
    let items = rows
        .into_iter()
        .map(|row| {
            let tags = tags.remove(&row.id).unwrap_or_default();
            row.with_tags(tags)
        })
        .collect();
    Ok(Json(Page::new(items, total, page)))
}

#[utoipa::path(
    get, path = "/api/v1/expenses/{expense_id}", tag = "expenses", params(("expense_id" = Uuid, Path)),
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
    patch, path = "/api/v1/expenses/{expense_id}", tag = "expenses", request_body = ExpensePatch,
    params(("expense_id" = Uuid, Path)),
    responses((status = 200, body = ExpenseRead), (status = 404), (status = 422))
)]
pub async fn patch(
    State(pool): State<PgPool>,
    user: CurrentUser,
    ValidPath(IdPath { id }): ValidPath<IdPath>,
    ValidJson(body): ValidJson<ExpensePatch>,
) -> Result<Json<ExpenseRead>, ApiError> {
    let mut tx = pool.begin().await?;
    // Ownership first: another user's Expense is 404 whatever the body holds.
    let owned = sqlx::query_scalar!(
        r#"SELECT EXISTS(SELECT 1 FROM expenses WHERE id = $1 AND user_id = $2) AS "owned!""#,
        id,
        user.id
    )
    .fetch_one(&mut *tx)
    .await?;
    if !owned {
        return Err(not_found());
    }
    let (set_description, description) = flatten(body.description);
    let (set_source_url, source_url) = flatten(body.source_url);
    let (set_category, category_id) = flatten(body.category_id);
    if let Some(category_id) = category_id {
        check_category(&mut tx, user.id, category_id).await?;
    }
    let updated = sqlx::query!(
        "UPDATE expenses SET
            amount = COALESCE($3, amount),
            currency = COALESCE($4, currency),
            date = COALESCE($5, date),
            is_planned = COALESCE($6, is_planned),
            description = CASE WHEN $7 THEN $8 ELSE description END,
            source_url = CASE WHEN $9 THEN $10 ELSE source_url END,
            category_id = CASE WHEN $11 THEN $12 ELSE category_id END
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
        source_url,
        set_category,
        category_id
    )
    .execute(&mut *tx)
    .await?;
    if updated.rows_affected() == 0 {
        return Err(not_found());
    }
    if let Some(tag_ids) = body.tag_ids {
        set_tags(&mut tx, user.id, id, tag_ids).await?;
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
    delete, path = "/api/v1/expenses/{expense_id}", tag = "expenses", params(("expense_id" = Uuid, Path)),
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
