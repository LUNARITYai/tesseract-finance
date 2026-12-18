use std::env;

/// Settings from the same environment variable names as the Python API. Only the URL scheme
/// differs: `DATABASE_URL` is a `postgres://` URL.
#[derive(Clone, Debug)]
pub struct Config {
    pub database_url: String,
    /// Until M5, every request acts as the user with this email.
    pub dev_user_email: String,
}

impl Config {
    pub fn from_env() -> Result<Self, String> {
        let database_url = env::var("DATABASE_URL").map_err(|_| "DATABASE_URL is not set")?;
        if !database_url.starts_with("postgres://") && !database_url.starts_with("postgresql://") {
            return Err("DATABASE_URL must be a postgres:// URL".into());
        }
        Ok(Self {
            database_url,
            dev_user_email: env::var("DEV_USER_EMAIL").unwrap_or_else(|_| "dev@example.com".into()),
        })
    }
}
