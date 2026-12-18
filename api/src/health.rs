use axum::{Json, extract::State};
use serde::Serialize;
use sqlx::PgPool;
use utoipa::ToSchema;

use crate::error::ApiError;

#[derive(Serialize, ToSchema)]
pub struct Health {
    status: &'static str,
    db: &'static str,
}

/// Answers `ok` when the database is reachable.
#[utoipa::path(get, path = "/health", tag = "health", responses((status = 200, body = Health)))]
pub async fn health(State(pool): State<PgPool>) -> Result<Json<Health>, ApiError> {
    sqlx::query!("SELECT 1 AS ok").fetch_one(&pool).await?;
    Ok(Json(Health {
        status: "ok",
        db: "ok",
    }))
}
