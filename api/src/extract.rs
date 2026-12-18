//! Request extractors that fail like FastAPI: a `422` with
//! `{"detail": [{"loc": [...], "msg": "...", "type": "..."}]}`.
//!
//! - [`ValidJson`]: `loc` starts with `body`. Put `#[serde(deny_unknown_fields)]` on the type to
//!   reject unknown fields (`type` `extra_forbidden`).
//! - [`ValidQuery`]: `loc` starts with `query`. Unknown parameters are ignored, as in FastAPI.
//! - [`ValidPath`]: `loc` starts with `path`. Use a struct of named fields ([`IdPath`]), so the
//!   error can name the parameter.
//!
//! `ValidJson` and `ValidQuery` also run the garde rules of the type (`#[derive(garde::Validate)]`,
//! `#[garde(skip)]` on fields without rules).

use axum::{
    body::Bytes,
    extract::{
        FromRequest, FromRequestParts, Path, Request, path::ErrorKind, rejection::PathRejection,
    },
    http::{StatusCode, request::Parts},
};
use garde::Validate;
use serde::de::DeserializeOwned;
use uuid::Uuid;

use crate::error::{ApiError, FieldError};

/// For `#[serde(deserialize_with = "trimmed")]`: strips surrounding whitespace from a string.
pub fn trimmed<'de, D: serde::Deserializer<'de>>(deserializer: D) -> Result<String, D::Error> {
    Ok(<String as serde::Deserialize>::deserialize(deserializer)?
        .trim()
        .to_owned())
}

pub struct ValidJson<T>(pub T);
pub struct ValidQuery<T>(pub T);
pub struct ValidPath<T>(pub T);

/// The usual path parameter: `/{expense_id}`, `/{category_id}` or `/{tag_id}`. The route's name
/// is what FastAPI puts in `loc`, so each route keeps its own.
#[derive(serde::Deserialize)]
pub struct IdPath {
    #[serde(alias = "expense_id", alias = "category_id", alias = "tag_id")]
    pub id: Uuid,
}

impl<T, S> FromRequest<S> for ValidJson<T>
where
    T: DeserializeOwned + Validate<Context = ()>,
    S: Send + Sync,
{
    type Rejection = ApiError;

    async fn from_request(request: Request, state: &S) -> Result<Self, ApiError> {
        let bytes = Bytes::from_request(request, state)
            .await
            .map_err(|rejection| ApiError::new(rejection.status(), rejection.body_text()))?;
        let mut deserializer = serde_json::Deserializer::from_slice(&bytes);
        let value: T = serde_path_to_error::deserialize(&mut deserializer)
            .map_err(|error| ApiError::Invalid(vec![body_error(&error)]))?;
        validate("body", &value)?;
        Ok(Self(value))
    }
}

impl<T, S> FromRequestParts<S> for ValidQuery<T>
where
    T: DeserializeOwned + Validate<Context = ()>,
    S: Send + Sync,
{
    type Rejection = ApiError;

    async fn from_request_parts(parts: &mut Parts, _: &S) -> Result<Self, ApiError> {
        let query = parts.uri.query().unwrap_or("");
        let deserializer =
            serde_urlencoded::Deserializer::new(form_urlencoded::parse(query.as_bytes()));
        let value: T = serde_path_to_error::deserialize(deserializer).map_err(|error| {
            let path = error.path().to_string();
            let message = error.inner().to_string();
            ApiError::Invalid(vec![match missing_field(&message) {
                Some(name) => FieldError::new("query", name, "Field required", "missing"),
                None => FieldError::new("query", &path, message, "invalid_value"),
            }])
        })?;
        validate("query", &value)?;
        Ok(Self(value))
    }
}

impl<T, S> FromRequestParts<S> for ValidPath<T>
where
    T: DeserializeOwned + Send,
    S: Send + Sync,
{
    type Rejection = ApiError;

    async fn from_request_parts(parts: &mut Parts, state: &S) -> Result<Self, ApiError> {
        match Path::<T>::from_request_parts(parts, state).await {
            Ok(Path(value)) => Ok(Self(value)),
            Err(PathRejection::FailedToDeserializePathParams(error)) => match error.kind() {
                ErrorKind::ParseErrorAtKey {
                    key,
                    value,
                    expected_type,
                } => Err(ApiError::Invalid(vec![FieldError::new(
                    "path",
                    key,
                    format!("`{value}` is not a valid {expected_type}"),
                    "invalid_value",
                )])),
                ErrorKind::DeserializeError { key, message, .. } => {
                    Err(ApiError::Invalid(vec![FieldError::new(
                        "path",
                        key,
                        message.as_str(),
                        "invalid_value",
                    )]))
                }
                // The route and its path type disagree: a bug, not a bad request.
                kind => {
                    tracing::error!(?kind, "path parameters do not match the route");
                    Err(ApiError::new(
                        StatusCode::INTERNAL_SERVER_ERROR,
                        "Internal Server Error",
                    ))
                }
            },
            Err(_) => Err(ApiError::new(
                StatusCode::INTERNAL_SERVER_ERROR,
                "Internal Server Error",
            )),
        }
    }
}

fn validate<T: Validate<Context = ()>>(place: &str, value: &T) -> Result<(), ApiError> {
    let Err(report) = value.validate() else {
        return Ok(());
    };
    Err(ApiError::Invalid(
        report
            .iter()
            .map(|(path, error)| {
                let message = error.message();
                let kind = if message.contains("lower than") {
                    "too_short"
                } else if message.contains("greater than") {
                    "too_long"
                } else {
                    "invalid_value"
                };
                FieldError::new(place, &path.to_string(), message, kind)
            })
            .collect(),
    ))
}

fn body_error(error: &serde_path_to_error::Error<serde_json::Error>) -> FieldError {
    let inner = error.inner();
    let message = inner.to_string();
    let path = error.path().to_string();
    if inner.is_syntax() || inner.is_eof() {
        return FieldError::new("body", "", "Invalid JSON", "json_invalid");
    }
    if let Some(name) = missing_field(&message) {
        return FieldError::new("body", name, "Field required", "missing");
    }
    if let Some(name) = message
        .strip_prefix("unknown field `")
        .and_then(|rest| rest.split('`').next())
    {
        return FieldError::new(
            "body",
            name,
            "Extra inputs are not permitted",
            "extra_forbidden",
        );
    }
    // serde_json appends " at line L column C" to its messages.
    let message = message.split(" at line ").next().unwrap_or(&message);
    FieldError::new("body", &path, message, "invalid_value")
}

fn missing_field(message: &str) -> Option<&str> {
    message
        .strip_prefix("missing field `")
        .and_then(|rest| rest.split('`').next())
}

#[cfg(test)]
mod tests {
    use axum::{Router, body::Body, http::Request, routing::get};
    use http_body_util::BodyExt;
    use serde::Deserialize;
    use serde_json::{Value, json};
    use tower::ServiceExt;

    use super::*;

    #[derive(Deserialize, Validate)]
    struct Page {
        #[garde(range(min = 1, max = 100))]
        limit: u32,
    }

    async fn call(uri: &str) -> (StatusCode, Value) {
        let app = Router::new().route(
            "/",
            get(|ValidQuery(page): ValidQuery<Page>| async move { page.limit.to_string() }),
        );
        let response = app
            .oneshot(Request::get(uri).body(Body::empty()).unwrap())
            .await
            .unwrap();
        let status = response.status();
        let body = response.into_body().collect().await.unwrap().to_bytes();
        (status, serde_json::from_slice(&body).unwrap_or(Value::Null))
    }

    #[tokio::test]
    async fn a_valid_query_passes() {
        assert_eq!(call("/?limit=5").await.0, StatusCode::OK);
    }

    #[tokio::test]
    async fn a_bad_value_is_located_in_the_query() {
        let (status, body) = call("/?limit=abc").await;

        assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
        assert_eq!(body["detail"][0]["loc"], json!(["query", "limit"]));
    }

    #[tokio::test]
    async fn a_missing_value_is_located_in_the_query() {
        let (_, body) = call("/").await;

        assert_eq!(body["detail"][0]["loc"], json!(["query", "limit"]));
        assert_eq!(body["detail"][0]["type"], "missing");
    }

    #[tokio::test]
    async fn a_rule_failure_is_located_in_the_query() {
        let (status, body) = call("/?limit=101").await;

        assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
        assert_eq!(body["detail"][0]["loc"], json!(["query", "limit"]));
    }
}
