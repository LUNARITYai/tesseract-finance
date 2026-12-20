//! The Rust API of tesseract-finance. [`build_router`] is the one place the app is assembled:
//! `main` and every test call it.
//!
//! Shared pieces for endpoints: [`current_user::CurrentUser`] (who acts), [`ApiError`] (errors),
//! and the [`extract`] module (`ValidJson`, `ValidQuery`, `ValidPath`).

mod categories;
mod config;
mod current_user;
mod error;
mod expenses;
mod extract;
mod health;
mod money;
mod pagination;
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
    paths(
        health::health,
        tags::list,
        tags::create,
        tags::rename,
        tags::delete,
        expenses::list,
        expenses::create,
        expenses::get,
        expenses::patch,
        expenses::delete,
        categories::list,
        categories::create,
        categories::rename,
        categories::delete
    ),
    components(schemas(
        health::Health,
        tags::TagRead,
        tags::TagWrite,
        error::FieldError,
        expenses::ExpenseRead,
        expenses::ExpenseTag,
        expenses::ExpenseCreate,
        expenses::ExpensePatch,
        categories::CategoryRead,
        categories::CategoryWrite
    ))
)]
struct ApiDoc;

/// The OpenAPI document as pretty JSON, the same one the server serves at `/openapi.json`.
pub fn openapi_json() -> String {
    ApiDoc::openapi()
        .to_pretty_json()
        .expect("the OpenAPI document serializes")
}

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
            "/api/v1/tags/{tag_id}",
            axum::routing::patch(tags::rename).delete(tags::delete),
        )
        .route(
            "/api/v1/expenses",
            get(expenses::list).post(expenses::create),
        )
        .route(
            "/api/v1/expenses/{expense_id}",
            get(expenses::get)
                .patch(expenses::patch)
                .delete(expenses::delete),
        )
        .route(
            "/api/v1/categories",
            get(categories::list).post(categories::create),
        )
        .route(
            "/api/v1/categories/{category_id}",
            axum::routing::patch(categories::rename).delete(categories::delete),
        )
        .merge(SwaggerUi::new("/docs").url("/openapi.json", ApiDoc::openapi()))
        .fallback(|| async { ApiError::not_found() })
        .method_not_allowed_fallback(|| async {
            ApiError::new(
                axum::http::StatusCode::METHOD_NOT_ALLOWED,
                "Method Not Allowed",
            )
        })
        .layer(TraceLayer::new_for_http())
        .with_state(AppState { pool, config })
}
