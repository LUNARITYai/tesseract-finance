//! The baseline migration is applied to every `#[sqlx::test]` database. This proves the pieces
//! of today's schema the HTTP tests of later tickets do not reach first. The full schema is
//! compared with the Python migrations' by the CI schema check.

use sqlx::PgPool;

#[sqlx::test]
async fn creates_every_table_except_procrastinates(pool: PgPool) {
    let tables: Vec<String> = sqlx::query_scalar!(
        r#"SELECT table_name AS "table_name!" FROM information_schema.tables
           WHERE table_schema = 'public' AND table_name NOT LIKE '\_sqlx%'
           ORDER BY table_name"#
    )
    .fetch_all(&pool)
    .await
    .unwrap();

    assert_eq!(
        tables,
        [
            "categories",
            "expense_tags",
            "expenses",
            "receipts",
            "tags",
            "users"
        ]
    );
}

#[sqlx::test]
async fn seeds_the_global_categories(pool: PgPool) {
    let names: Vec<String> =
        sqlx::query_scalar!("SELECT name FROM categories WHERE user_id IS NULL ORDER BY name")
            .fetch_all(&pool)
            .await
            .unwrap();

    assert_eq!(
        names,
        [
            "Entertainment",
            "Groceries",
            "Health",
            "Housing",
            "Music gear",
            "Other",
            "Transport"
        ]
    );
}
