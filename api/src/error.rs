use axum::{
    Json,
    http::StatusCode,
    response::{IntoResponse, Response},
};
use serde::Serialize;
use serde_json::{Value, json};
use utoipa::ToSchema;

/// An error that renders as `{"detail": "...", "code": "..."}`, like the Python API, or, for
/// request validation, as FastAPI's `{"detail": [{"loc": [...], "msg": "...", "type": "..."}]}`.
#[derive(Debug)]
pub enum ApiError {
    Plain {
        status: StatusCode,
        detail: String,
        /// Says more than the status does (`image_too_large`). `None` derives it from the status.
        code: Option<&'static str>,
    },
    /// A `422` from request validation: one entry per wrong field.
    Invalid(Vec<FieldError>),
}

/// One wrong field of a request. `loc` is FastAPI's: `["body", "name"]`, `["path", "id"]`,
/// `["query", "limit"]`.
#[derive(Debug, Serialize, ToSchema)]
pub struct FieldError {
    pub loc: Vec<Value>,
    pub msg: String,
    #[serde(rename = "type")]
    pub kind: String,
}

impl FieldError {
    /// `place` is `body`, `path` or `query`; `path` is a dotted path like `name` or `items[0].x`.
    pub fn new(place: &str, path: &str, msg: impl Into<String>, kind: impl Into<String>) -> Self {
        let mut loc = vec![json!(place)];
        for part in path.split('.').filter(|p| !p.is_empty() && *p != "?") {
            // `items[0]` is `"items", 0`
            let (key, mut rest) = part.split_once('[').map_or((part, ""), |(k, r)| (k, r));
            if !key.is_empty() {
                loc.push(json!(key));
            }
            while let Some((index, tail)) = rest.split_once(']') {
                loc.push(
                    index
                        .parse::<u64>()
                        .map_or_else(|_| json!(index), |i| json!(i)),
                );
                rest = tail.strip_prefix('[').unwrap_or(tail);
            }
        }
        Self {
            loc,
            msg: msg.into(),
            kind: kind.into(),
        }
    }
}

impl ApiError {
    pub fn new(status: StatusCode, detail: impl Into<String>) -> Self {
        Self::Plain {
            status,
            detail: detail.into(),
            code: None,
        }
    }

    /// Like [`ApiError::new`], with a `code` that says more than the status.
    pub fn with_code(status: StatusCode, detail: impl Into<String>, code: &'static str) -> Self {
        Self::Plain {
            status,
            detail: detail.into(),
            code: Some(code),
        }
    }

    pub fn not_found() -> Self {
        Self::new(StatusCode::NOT_FOUND, "Not Found")
    }

    /// `404` with the resource's own message, for instance `"Tag not found"`.
    pub fn not_found_with(detail: impl Into<String>) -> Self {
        Self::new(StatusCode::NOT_FOUND, detail)
    }

    pub fn conflict(detail: impl Into<String>) -> Self {
        Self::new(StatusCode::CONFLICT, detail)
    }

    pub fn forbidden(detail: impl Into<String>) -> Self {
        Self::new(StatusCode::FORBIDDEN, detail)
    }

    /// A `422` found after request validation (an unknown `category_id`): the `{detail, code}`
    /// shape, not the validation list.
    pub fn unprocessable(detail: impl Into<String>) -> Self {
        Self::new(StatusCode::UNPROCESSABLE_ENTITY, detail)
    }

    /// A unique-index violation is the `conflict()` the caller names; any other database error
    /// is a `500`.
    pub fn from_unique_violation(error: sqlx::Error, conflict: impl FnOnce() -> Self) -> Self {
        match error.as_database_error() {
            Some(db) if db.is_unique_violation() => conflict(),
            _ => error.into(),
        }
    }

    /// The status phrase in snake case: `404` is `not_found`.
    fn derived_code(status: StatusCode) -> String {
        status
            .canonical_reason()
            .unwrap_or("error")
            .to_lowercase()
            .replace([' ', '-'], "_")
    }
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        match self {
            Self::Plain {
                status,
                detail,
                code,
            } => {
                let code = code.map_or_else(|| Self::derived_code(status), str::to_owned);
                (status, Json(json!({"detail": detail, "code": code}))).into_response()
            }
            Self::Invalid(errors) => (
                StatusCode::UNPROCESSABLE_ENTITY,
                Json(json!({"detail": errors})),
            )
                .into_response(),
        }
    }
}

impl From<sqlx::Error> for ApiError {
    fn from(error: sqlx::Error) -> Self {
        tracing::error!(%error, "database error");
        Self::new(StatusCode::INTERNAL_SERVER_ERROR, "Internal Server Error")
    }
}
