use axum::{Json, extract::State, http::StatusCode};
use chrono::{DateTime, Utc};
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
pub struct TagRead {
    id: Uuid,
    name: String,
    created_at: DateTime<Utc>,
}

#[derive(Deserialize, Validate, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct TagWrite {
    #[serde(deserialize_with = "trimmed")]
    #[garde(length(chars, min = 1, max = 50))]
    #[schema(min_length = 1, max_length = 50)]
    name: String,
}

fn trimmed<'de, D: Deserializer<'de>>(deserializer: D) -> Result<String, D::Error> {
    Ok(String::deserialize(deserializer)?.trim().to_owned())
}

fn duplicate_name(error: sqlx::Error) -> ApiError {
    match error.as_database_error() {
        Some(db) if db.is_unique_violation() => {
            ApiError::conflict("A tag with this name already exists")
        }
        _ => error.into(),
    }
}

fn not_found() -> ApiError {
    ApiError::not_found_with("Tag not found")
}

/// The user's Tags, ordered by name.
#[utoipa::path(get, path = "/api/v1/tags", tag = "tags", responses((status = 200, body = Vec<TagRead>)))]
pub async fn list(
    State(pool): State<PgPool>,
    user: CurrentUser,
) -> Result<Json<Vec<TagRead>>, ApiError> {
    let tags = sqlx::query_as!(
        TagRead,
        "SELECT id, name, created_at FROM tags WHERE user_id = $1 ORDER BY name, id",
        user.id
    )
    .fetch_all(&pool)
    .await?;
    Ok(Json(tags))
}

/// `409` when the user has a Tag with this name, ignoring case.
#[utoipa::path(
    post, path = "/api/v1/tags", tag = "tags", request_body = TagWrite,
    responses((status = 201, body = TagRead), (status = 409), (status = 422))
)]
pub async fn create(
    State(pool): State<PgPool>,
    user: CurrentUser,
    ValidJson(body): ValidJson<TagWrite>,
) -> Result<(StatusCode, Json<TagRead>), ApiError> {
    let tag = sqlx::query_as!(
        TagRead,
        "INSERT INTO tags (id, user_id, name) VALUES ($1, $2, $3) RETURNING id, name, created_at",
        Uuid::new_v4(),
        user.id,
        body.name
    )
    .fetch_one(&pool)
    .await
    .map_err(duplicate_name)?;
    Ok((StatusCode::CREATED, Json(tag)))
}

#[utoipa::path(
    patch, path = "/api/v1/tags/{tag_id}", tag = "tags", request_body = TagWrite,
    params(("tag_id" = Uuid, Path)),
    responses((status = 200, body = TagRead), (status = 404), (status = 409), (status = 422))
)]
pub async fn rename(
    State(pool): State<PgPool>,
    user: CurrentUser,
    ValidPath(IdPath { id }): ValidPath<IdPath>,
    ValidJson(body): ValidJson<TagWrite>,
) -> Result<Json<TagRead>, ApiError> {
    sqlx::query_as!(
        TagRead,
        "UPDATE tags SET name = $3 WHERE id = $1 AND user_id = $2 RETURNING id, name, created_at",
        id,
        user.id,
        body.name
    )
    .fetch_optional(&pool)
    .await
    .map_err(duplicate_name)?
    .map(Json)
    .ok_or_else(not_found)
}

/// Removes the Tag from the user's Expenses too (`ON DELETE CASCADE`).
#[utoipa::path(
    delete, path = "/api/v1/tags/{tag_id}", tag = "tags", params(("tag_id" = Uuid, Path)),
    responses((status = 204), (status = 404), (status = 422))
)]
pub async fn delete(
    State(pool): State<PgPool>,
    user: CurrentUser,
    ValidPath(IdPath { id }): ValidPath<IdPath>,
) -> Result<StatusCode, ApiError> {
    let result = sqlx::query!(
        "DELETE FROM tags WHERE id = $1 AND user_id = $2",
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
