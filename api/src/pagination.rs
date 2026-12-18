//! Pagination: [`PageParams`] (`limit` and `offset` of a list request) and the [`Page`] envelope
//! `{items, total, limit, offset}`.
//!
//! A list handler takes `ValidQuery<PageParams>` next to its own filter query (unknown query
//! parameters are ignored, so both read the same query string).

use garde::Validate;
use serde::{Deserialize, Serialize};
use utoipa::{IntoParams, ToSchema};

#[derive(Clone, Copy, Debug, Deserialize, Validate, IntoParams)]
#[into_params(parameter_in = Query)]
pub struct PageParams {
    /// 1 to 100, default 20.
    #[serde(default = "default_limit")]
    #[garde(range(min = 1, max = 100))]
    limit: i64,
    /// From 0, default 0.
    #[serde(default)]
    #[garde(range(min = 0))]
    offset: i64,
}

fn default_limit() -> i64 {
    20
}

impl PageParams {
    pub fn limit(&self) -> i64 {
        self.limit
    }

    pub fn offset(&self) -> i64 {
        self.offset
    }
}

#[derive(Serialize, ToSchema)]
pub struct Page<T> {
    items: Vec<T>,
    total: i64,
    limit: i64,
    offset: i64,
}

impl<T> Page<T> {
    pub fn new(items: Vec<T>, total: i64, params: PageParams) -> Self {
        Self {
            items,
            total,
            limit: params.limit,
            offset: params.offset,
        }
    }
}
