//! The Rust API of tesseract-finance. [`build_router`] is the one place the app is assembled:
//! `main` and every test call it.
//!
//! Shared pieces for endpoints: [`current_user::CurrentUser`] (who acts), [`ApiError`] (errors),
//! and the [`extract`] module (`ValidJson`, `ValidQuery`, `ValidPath`).

mod config;
mod current_user;
mod error;
mod extract;
mod health;
mod tags;

use axum::{Router, extract::FromRef, routing::get};
use sqlx::PgPool;
use tower_http::trace::TraceLayer;
use utoipa::OpenApi;
use utoipa_swagger_ui::SwaggerUi;

pub use config::Config;
pub use error::ApiError;

#[derive(OpenApi)]
#[openapi(
    info(title = "TesseractFinance"),
    paths(health::health, tags::list, tags::create, tags::rename, tags::delete),
    components(schemas(health::Health, tags::TagRead, tags::TagWrite, error::FieldError))
)]
struct ApiDoc;

/// What handlers share. Extract the parts with `State<PgPool>` or `State<Config>`.
#[derive(Clone)]
pub(crate) struct AppState {
    pool: PgPool,
    config: Config,
}

impl FromRef<AppState> for PgPool {
    fn from_ref(state: &AppState) -> Self {
        state.pool.clone()
    }
}

impl FromRef<AppState> for Config {
    fn from_ref(state: &AppState) -> Self {
        state.config.clone()
    }
}

/// Builds the whole app from its configuration and a connection pool.
pub fn build_router(config: Config, pool: PgPool) -> Router {
    Router::new()
        .route("/health", get(health::health))
        .route("/api/v1/tags", get(tags::list).post(tags::create))
        .route(
            "/api/v1/tags/{id}",
            axum::routing::patch(tags::rename).delete(tags::delete),
        )
        .merge(SwaggerUi::new("/docs").url("/openapi.json", ApiDoc::openapi()))
        .fallback(|| async { ApiError::not_found() })
        .layer(TraceLayer::new_for_http())
        .with_state(AppState { pool, config })
}
