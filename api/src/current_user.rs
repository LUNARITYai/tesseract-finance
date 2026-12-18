use axum::{extract::FromRequestParts, http::request::Parts};
use sqlx::PgPool;
use uuid::Uuid;

use crate::{AppState, error::ApiError};

/// The user a request acts as. Until M5 that is the user named by `DEV_USER_EMAIL`, created on
/// first use. M5 replaces this extractor's implementation (a JWT) without changing the routes.
pub struct CurrentUser {
    pub id: Uuid,
}

impl FromRequestParts<AppState> for CurrentUser {
    type Rejection = ApiError;

    async fn from_request_parts(_: &mut Parts, state: &AppState) -> Result<Self, ApiError> {
        let id = ensure_user(&state.pool, &state.config.dev_user_email).await?;
        Ok(Self { id })
    }
}

/// Insert (ignoring a conflict), then read back: safe when two requests race to create it.
async fn ensure_user(pool: &PgPool, email: &str) -> Result<Uuid, sqlx::Error> {
    let email = email.to_lowercase();
    sqlx::query!(
        "INSERT INTO users (id, email) VALUES ($1, $2) ON CONFLICT (email) DO NOTHING",
        Uuid::new_v4(),
        email
    )
    .execute(pool)
    .await?;
    sqlx::query_scalar!("SELECT id FROM users WHERE email = $1", email)
        .fetch_one(pool)
        .await
}
