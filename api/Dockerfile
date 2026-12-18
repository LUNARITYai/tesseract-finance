# syntax=docker/dockerfile:1
FROM rust:1.100.1-slim-bookworm AS build
WORKDIR /app
# The query metadata in .sqlx stands in for a database at build time.
ENV SQLX_OFFLINE=true
COPY Cargo.toml Cargo.lock rust-toolchain.toml ./
# Build the dependencies first, so a source change does not rebuild them.
RUN mkdir src && echo 'fn main() {}' > src/main.rs && touch src/lib.rs \
    && cargo build --release && rm -rf src
COPY .sqlx ./.sqlx
COPY migrations ./migrations
COPY src ./src
RUN touch src/main.rs src/lib.rs && cargo build --release

FROM debian:bookworm-slim AS api
COPY --from=build /app/target/release/tesseract-finance /usr/local/bin/tesseract-finance
EXPOSE 8001
CMD ["tesseract-finance"]
