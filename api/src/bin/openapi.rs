//! Prints the OpenAPI document to stdout: `cargo run --bin openapi`. Needs no database and no
//! server, so clients can generate their types offline and in CI.

fn main() {
    println!("{}", tesseract_finance::openapi_json());
}
