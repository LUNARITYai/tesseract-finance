//! The Rust API of tesseract-finance. [`build_router`] is the one place the app is assembled:
//! `main` and every test call it.

mod config;
mod error;
mod health;

use axum::{Router, routing::get};
use sqlx::PgPool;
use tower_http::trace::TraceLayer;
use utoipa::OpenApi;
use utoipa_swagger_ui::SwaggerUi;

pub use config::Config;
pub use error::ApiError;

#[derive(OpenApi)]
#[openapi(
    info(title = "TesseractFinance"),
    paths(health::health),
    components(schemas(health::Health))
)]
struct ApiDoc;

/// Builds the whole app from its configuration and a connection pool.
pub fn build_router(_config: Config, pool: PgPool) -> Router {
    Router::new()
        .route("/health", get(health::health))
        .merge(SwaggerUi::new("/docs").url("/openapi.json", ApiDoc::openapi()))
        .fallback(|| async { ApiError::not_found() })
        .layer(TraceLayer::new_for_http())
        .with_state(pool)
}
