use axum::{Json, extract::State, http::StatusCode};
use garde::Validate;
use serde::{Deserialize, Deserializer, Serialize};
use sqlx::PgPool;
use utoipa::ToSchema;
use uuid::Uuid;

use crate::{
    current_user::CurrentUser,
    error::ApiError,
    extract::{IdPath, ValidJson, ValidPath},
};

#[derive(Serialize, ToSchema)]
pub struct CategoryRead {
    id: Uuid,
    name: String,
    /// A Global category belongs to no user and is read-only.
    is_global: bool,
}

#[derive(Deserialize, Validate, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct CategoryWrite {
    #[serde(deserialize_with = "trimmed")]
    #[garde(length(chars, min = 1, max = 100))]
    #[schema(min_length = 1, max_length = 100)]
    name: String,
}

fn trimmed<'de, D: Deserializer<'de>>(deserializer: D) -> Result<String, D::Error> {
    Ok(String::deserialize(deserializer)?.trim().to_owned())
}

fn name_taken() -> ApiError {
    ApiError::conflict("Category name already in use")
}

/// The unique indexes decide a race that the name check in the SQL cannot.
fn duplicate_name(error: sqlx::Error) -> ApiError {
    match error.as_database_error() {
        Some(db) if db.is_unique_violation() => name_taken(),
        _ => error.into(),
    }
}

fn not_found() -> ApiError {
    ApiError::not_found_with("Category not found")
}

/// Fails with `404` for a Category the user cannot see, `403` for a Global one.
async fn ensure_writable(pool: &PgPool, user_id: Uuid, id: Uuid) -> Result<(), ApiError> {
    let owner = sqlx::query_scalar!(
        "SELECT user_id FROM categories WHERE id = $1 AND (user_id IS NULL OR user_id = $2)",
        id,
        user_id
    )
    .fetch_optional(pool)
    .await?
    .ok_or_else(not_found)?;
    match owner {
        Some(_) => Ok(()),
        None => Err(ApiError::forbidden("Global categories are read-only")),
    }
}

/// Global categories and the user's own, ordered by name.
#[utoipa::path(get, path = "/api/v1/categories", tag = "categories", responses((status = 200, body = Vec<CategoryRead>)))]
pub async fn list(
    State(pool): State<PgPool>,
    user: CurrentUser,
) -> Result<Json<Vec<CategoryRead>>, ApiError> {
    let categories = sqlx::query_as!(
        CategoryRead,
        r#"SELECT id, name, user_id IS NULL AS "is_global!" FROM categories
           WHERE user_id IS NULL OR user_id = $1 ORDER BY name, id"#,
        user.id
    )
    .fetch_all(&pool)
    .await?;
    Ok(Json(categories))
}

/// `409` when the name equals, ignoring case, a Global category or one of the user's own.
#[utoipa::path(
    post, path = "/api/v1/categories", tag = "categories", request_body = CategoryWrite,
    responses((status = 201, body = CategoryRead), (status = 409), (status = 422))
)]
pub async fn create(
    State(pool): State<PgPool>,
    user: CurrentUser,
    ValidJson(body): ValidJson<CategoryWrite>,
) -> Result<(StatusCode, Json<CategoryRead>), ApiError> {
    let category = sqlx::query_as!(
        CategoryRead,
        r#"INSERT INTO categories (id, user_id, name)
           SELECT $1, $2, $3::varchar
           WHERE NOT EXISTS (
               SELECT 1 FROM categories
               WHERE (user_id IS NULL OR user_id = $2) AND lower(name) = lower($3::text))
           RETURNING id, name, user_id IS NULL AS "is_global!""#,
        Uuid::new_v4(),
        user.id,
        body.name
    )
    .fetch_optional(&pool)
    .await
    .map_err(duplicate_name)?
    .ok_or_else(name_taken)?;
    Ok((StatusCode::CREATED, Json(category)))
}

/// `403` for a Global category, `404` for another user's, `409` for a name already in use.
#[utoipa::path(
    patch, path = "/api/v1/categories/{category_id}", tag = "categories", request_body = CategoryWrite,
    params(("category_id" = Uuid, Path)),
    responses((status = 200, body = CategoryRead), (status = 403), (status = 404), (status = 409), (status = 422))
)]
pub async fn rename(
    State(pool): State<PgPool>,
    user: CurrentUser,
    ValidPath(IdPath { id }): ValidPath<IdPath>,
    ValidJson(body): ValidJson<CategoryWrite>,
) -> Result<Json<CategoryRead>, ApiError> {
    ensure_writable(&pool, user.id, id).await?;
    sqlx::query_as!(
        CategoryRead,
        r#"UPDATE categories SET name = $3 WHERE id = $1 AND user_id = $2
             AND NOT EXISTS (
               SELECT 1 FROM categories
               WHERE (user_id IS NULL OR user_id = $2) AND id <> $1 AND lower(name) = lower($3::text))
           RETURNING id, name, user_id IS NULL AS "is_global!""#,
        id,
        user.id,
        body.name
    )
    .fetch_optional(&pool)
    .await
    .map_err(duplicate_name)?
    .map(Json)
    .ok_or_else(name_taken)
}

/// Its Expenses stay, with no Category (`ON DELETE SET NULL`).
#[utoipa::path(
    delete, path = "/api/v1/categories/{category_id}", tag = "categories", params(("category_id" = Uuid, Path)),
    responses((status = 204), (status = 403), (status = 404), (status = 422))
)]
pub async fn delete(
    State(pool): State<PgPool>,
    user: CurrentUser,
    ValidPath(IdPath { id }): ValidPath<IdPath>,
) -> Result<StatusCode, ApiError> {
    ensure_writable(&pool, user.id, id).await?;
    sqlx::query!(
        "DELETE FROM categories WHERE id = $1 AND user_id = $2",
        id,
        user.id
    )
    .execute(&pool)
    .await?;
    Ok(StatusCode::NO_CONTENT)
}
