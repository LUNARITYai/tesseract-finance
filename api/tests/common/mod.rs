//! Test harness: each test is a `#[sqlx::test]` (a fresh database with `./migrations` applied)
//! that builds the real app and sends requests through it with `oneshot`. No network, no mocks.
#![allow(dead_code)] // each test file uses a subset

use axum::{
    Router,
    body::Body,
    http::{Method, Request, StatusCode},
};
use http_body_util::BodyExt;
use serde_json::Value;
use sqlx::PgPool;
use tesseract_finance::{Config, build_router};
use tower::ServiceExt;

/// The app, acting as `DEV_USER_EMAIL=dev@example.com`.
pub fn app(pool: PgPool) -> Router {
    app_for(pool, "dev@example.com")
}

/// The app, acting as the user `email`. Two of these on one pool are users A and B.
pub fn app_for(pool: PgPool, email: &str) -> Router {
    let config = Config {
        database_url: String::new(), // the pool is already connected
        dev_user_email: email.to_owned(),
    };
    build_router(config, pool)
}

pub struct Reply {
    pub status: StatusCode,
    pub body: Vec<u8>,
}

impl Reply {
    pub fn json(&self) -> Value {
        serde_json::from_slice(&self.body).expect("the body is JSON")
    }
}

pub async fn send(app: &Router, method: Method, uri: &str, body: Option<Value>) -> Reply {
    let mut builder = Request::builder().method(method).uri(uri);
    let body = match body {
        Some(json) => {
            builder = builder.header("content-type", "application/json");
            Body::from(json.to_string())
        }
        None => Body::empty(),
    };
    let response = app
        .clone()
        .oneshot(builder.body(body).unwrap())
        .await
        .unwrap();
    let status = response.status();
    let body = response.into_body().collect().await.unwrap().to_bytes();
    Reply {
        status,
        body: body.to_vec(),
    }
}

pub async fn get(app: &Router, uri: &str) -> Reply {
    send(app, Method::GET, uri, None).await
}

pub async fn post(app: &Router, uri: &str, body: Value) -> Reply {
    send(app, Method::POST, uri, Some(body)).await
}

pub async fn patch(app: &Router, uri: &str, body: Value) -> Reply {
    send(app, Method::PATCH, uri, Some(body)).await
}

pub async fn delete(app: &Router, uri: &str) -> Reply {
    send(app, Method::DELETE, uri, None).await
}

/// Sends `body` as is (not necessarily JSON) with a JSON content type.
pub async fn send_raw(app: &Router, method: Method, uri: &str, body: &str) -> Reply {
    let request = Request::builder()
        .method(method)
        .uri(uri)
        .header("content-type", "application/json")
        .body(Body::from(body.to_owned()))
        .unwrap();
    let response = app.clone().oneshot(request).await.unwrap();
    let status = response.status();
    let body = response.into_body().collect().await.unwrap().to_bytes();
    Reply {
        status,
        body: body.to_vec(),
    }
}
